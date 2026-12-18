# Arus Rails: A Double-Entry Ledger for an IDR to USDC Payment Rail with Bounded On-Chain Liquidity

*A portfolio project. Demonstration software only: no real money, banks, blockchains or payment providers are involved, and the application has no authentication (one seeded demo user).*

![Overview of the analytics dashboard](docs/screenshots/hero.png)

*Figure 1. The operator dashboard. Key figures, net flows, pool liquidity and USDC supply are computed in SQL from the ledger. The right-hand rail simulates the payment provider.*

---

## Abstract

Payment rails that convert between fiat currency and stablecoins must move value correctly under retries, duplicate notifications, concurrent requests and partial failure. This project implements a small but complete rail ("Arus", Indonesian for *current* or *flow*): Indonesian rupiah (IDR) arrives by bank transfer and becomes USDC in a user's wallet, and USDC is redeemed back into IDR paid to a bank account. Every movement is recorded on an append-only double-entry ledger in PostgreSQL. Inflows are bounded by a fixed on-chain liquidity pool of 250,000 USDC, and pending deposits reserve liquidity before funds arrive. We state the invariants the system maintains, describe how each one is enforced (in application code, in the database, or in both), and evaluate them with 64 automated tests, including concurrency tests against a real database. A 30-day replay of 144 synthetic events through the production code paths finishes with zero unbalanced transactions and a 100.00% backing ratio.

## 1. Introduction

A ledger is the system of record for money: it must never create or destroy value by accident, and it must be able to explain every balance. Three properties make that hard in practice:

1. **External events are unreliable.** Payment providers (PSPs) deliver webhooks at least once, sometimes out of order, sometimes for the wrong amount.
2. **Clients retry.** A network timeout on "withdraw 50 USDC" must not become two withdrawals.
3. **Requests race.** Two withdrawals issued at the same moment must not both pass a balance check that only one can satisfy.

This project addresses each of them with standard, well-understood techniques (double-entry bookkeeping, idempotency keys, signed webhooks, row-level locking and compare-and-set state transitions) and makes the result inspectable: every chart on the dashboard can be switched to a table view or to the exact SQL that produced it.

**Contributions.**

- A relational data model and a single posting function, `postEntries()`, that rejects any posting that does not balance to zero per currency (Section 3).
- A liquidity-bounded inflow design in which deposits draw from a finite pool and pending deposits hold reservations (Section 4).
- An explicit list of invariants, with an enforcement point for each (Section 5).
- A reconciliation and analytics layer written in raw SQL, using window functions, `FILTER` aggregates, `date_bin` and lateral joins (Section 6).
- An evaluation consisting of unit, integration and concurrency tests, plus a 30-day deterministic replay (Section 7).

## 2. Background

**Double-entry bookkeeping.** Every transaction is recorded as at least two entries whose signed amounts sum to zero, so value only ever moves between accounts and the sum of all balances is constant [1]. We use signed integers: a positive entry increases an account's balance and a negative entry decreases it. An account's balance is never stored; it is always `SUM(amount)` over its entries.

**Minor units.** Floating-point numbers cannot represent most decimal fractions exactly. All amounts are therefore stored as `BigInt` in minor units: IDR has 0 decimals, and USDC has 6 decimals ("micro"), so 99.5 USDC is `99500000`. Conversions use integer division, which floors, so any rounding remainder stays with the platform.

**Idempotency.** A client attaches an `Idempotency-Key` to each request. The server stores the key with a hash of the request body; a retry with the same key and body returns the original result, and a retry with the same key but a different body is rejected [3].

**Webhook authenticity.** The PSP signs the raw request body with HMAC-SHA256 [4]. The receiver recomputes the signature and compares in constant time.

## 3. System Design

### 3.1 Architecture

```mermaid
flowchart LR
    subgraph Client
        UI[Dashboard UI]
    end
    subgraph App[Next.js route handlers]
        DEP[POST /api/deposits]
        WD[POST /api/withdrawals]
        WH[POST /api/webhooks/psp]
        REC[GET /api/reconcile]
        AN[GET /api/analytics/flows]
    end
    subgraph Mock[Mock PSP, separate module]
        SIM[POST /api/mock-psp/:event]
    end
    DB[(PostgreSQL 16)]

    UI -->|Idempotency-Key| DEP
    UI -->|Idempotency-Key| WD
    UI --> SIM
    SIM -->|HMAC-signed HTTP| WH
    DEP --> DB
    WD --> DB
    WH --> DB
    REC -->|raw SQL| DB
    AN -->|raw SQL| DB
```

*Figure 2. Components. The mock PSP signs events and delivers them over HTTP to the real webhook handler, which cannot tell it is being tested.*

### 3.2 Data model

| Table | Purpose |
|---|---|
| `Account` | A ledger account, identified by a unique `code` such as `pool:USDC` or `user:<id>:USDC`, with one currency. |
| `Transaction` | One business movement (deposit, withdrawal, pool funding): status, locked FX rate, amounts, the idempotency key and a request hash. |
| `LedgerEntry` | One signed amount on one account for one transaction. Append-only. |
| `WebhookEvent` | Every accepted PSP event, keyed by the PSP's unique `eventId`. |

The accounts are:

| Account | Currency | Meaning |
|---|---|---|
| `world:IDR` | IDR | The outside banking system. Goes negative when IDR flows in. |
| `treasury:IDR` | IDR | IDR reserves held by the platform. |
| `treasury:USDC` | USDC | Issuer account. Its negative balance is all USDC ever issued. |
| `pool:USDC` | USDC | On-chain liquidity pool: the USDC inventory deposits draw from. |
| `fees:USDC` | USDC | Fee revenue (50 basis points per conversion). |
| `pending_payout:USDC` | USDC | Funds on hold while a payout is in flight. |
| `user:<id>:USDC` | USDC | The user's wallet. |

### 3.3 Postings

The worked examples below use a rate of 16,000 IDR per USDC and a fee of 50 basis points. The dashboard runs at 18,200.

**Pool funding (once, by the seed).**

| Account | Amount |
|---|---|
| `treasury:USDC` | -250,000,000,000 |
| `pool:USDC` | +250,000,000,000 |

**Inflow.** The user deposits Rp1.600.000: gross 100 USDC, fee 0.5 USDC, net 99.5 USDC. Creating the deposit posts nothing; the entries below are written when the signed `payment.succeeded` webhook arrives with the expected amount. A mismatched amount marks the deposit `FAILED` and posts nothing.

| Account | Amount |
|---|---|
| `world:IDR` | -1,600,000 |
| `treasury:IDR` | +1,600,000 |
| `pool:USDC` | -100,000,000 |
| `user:<id>:USDC` | +99,500,000 |
| `fees:USDC` | +500,000 |

**Outflow, step 1: hold.** The user withdraws 50 USDC: fee 0.25 USDC, net 49.75 USDC, payout Rp796.000.

| Account | Amount |
|---|---|
| `user:<id>:USDC` | -50,000,000 |
| `pending_payout:USDC` | +50,000,000 |

**Outflow, step 2a: `payout.succeeded`.**

| Account | Amount |
|---|---|
| `pending_payout:USDC` | -50,000,000 |
| `pool:USDC` | +49,750,000 |
| `fees:USDC` | +250,000 |
| `treasury:IDR` | -796,000 |
| `world:IDR` | +796,000 |

**Outflow, step 2b: `payout.failed`** releases the hold.

| Account | Amount |
|---|---|
| `pending_payout:USDC` | -50,000,000 |
| `user:<id>:USDC` | +50,000,000 |

### 3.4 Transaction lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING: create (rate locked, liquidity reserved or funds held)
    PENDING --> COMPLETED: payment.succeeded (amount matches) / payout.succeeded
    PENDING --> FAILED: amount mismatch / payout.failed
    COMPLETED --> [*]
    FAILED --> [*]
```

*Figure 3. The only legal transitions. Any other event is recorded, logged and ignored.*

## 4. Bounded Liquidity

Deposits do not mint USDC. They transfer it out of `pool:USDC`, whose capacity is fixed at 250,000 USDC. Free liquidity is defined as

```
available = balance(pool:USDC) - SUM(amountUsdc of DEPOSIT transactions in PENDING)
```

A pending deposit reserves its gross USDC at creation time, before any money arrives. Without the reservation, two Rp1.8 billion deposits could both be accepted against the same 100,000 USDC, and whichever settled second would have nothing to pay out. `POST /api/deposits` locks the pool account row (`SELECT ... FOR UPDATE`), recomputes `available`, and rejects with `422 INSUFFICIENT_LIQUIDITY` if the deposit does not fit. A failed deposit leaves `PENDING`, which releases its reservation automatically. Settled withdrawals return the net USDC to the pool.

USDC *in circulation* is defined as issued USDC that has left the pool, `-(balance(treasury:USDC) + balance(pool:USDC))`. The backing ratio compares IDR reserves with that liability valued at the current rate.

## 5. Invariants and Their Enforcement

| # | Invariant | Enforced by |
|---|---|---|
| I1 | Every transaction's entries sum to zero per currency. | `postEntries()` checks each currency before writing; reconciliation re-checks with `GROUP BY ... HAVING SUM(amount) <> 0`. |
| I2 | Ledger entries are never modified or deleted. | A PostgreSQL trigger raises on `UPDATE` or `DELETE` of `LedgerEntry`. |
| I3 | No amount is ever a float. | `BigInt` minor units end to end; all arithmetic lives in `src/lib/money.ts`. Chart geometry converts to numbers only at the drawing edge. |
| I4 | A state change and its entries are atomic. | Both happen inside one `prisma.$transaction`. |
| I5 | One idempotency key creates at most one transaction. | Unique constraint on `idempotencyKey`; a concurrent loser catches the unique violation and returns the winner's row. A different body under the same key returns 409. |
| I6 | A webhook event is applied at most once. | Unique constraint on `WebhookEvent.eventId`, inserted in the same database transaction as its effects. |
| I7 | Status only moves `PENDING -> COMPLETED` or `PENDING -> FAILED`. | Compare-and-set: `UPDATE ... WHERE id = $1 AND status = 'PENDING'`, which affects exactly one row or none. |
| I8 | A wallet cannot be overspent by concurrent withdrawals. | The wallet account row is locked with `FOR UPDATE` before the balance check and the hold. |
| I9 | The pool cannot be over-reserved by concurrent deposits. | The pool account row is locked with `FOR UPDATE` before the liquidity check. |
| I10 | The FX rate of a transaction never changes. | The rate is read once and stored on the row; settlement uses only stored amounts. |
| I11 | Only authentic webhooks are processed. | HMAC-SHA256 over the raw body, compared with `crypto.timingSafeEqual`; failures return 401. |

Database-level checks back up the application: amounts on ledger entries are non-zero, transaction amounts are non-negative, and the FX rate is positive.

## 6. Reconciliation and Analytics

`GET /api/reconcile` runs its checks in a single `REPEATABLE READ` transaction, so reserves, circulation and pool figures come from one consistent snapshot. It reports unbalanced transactions (I1), IDR reserves, USDC in circulation, the backing ratio, fee revenue, funds on hold, pool liquidity, and payouts stuck in `PENDING` for more than ten minutes.

`GET /api/analytics/flows?range=24h|7d|30d|90d` produces the dashboard's time series in one query:

- `generate_series` over `date_bin` builds equal-width buckets (1 hour, 6 hours, 1 day or 3 days), so empty periods still appear;
- `SUM(...) FILTER (WHERE ...)` splits ledger entries into inflow, outflow, fees and pool and supply changes in one pass;
- `SUM(...) OVER (ORDER BY bucket)` turns changes into levels, running over the full history so that the first bucket starts at the true level rather than at zero;
- a `LEFT JOIN LATERAL` carries the last known level through buckets with no activity.

The query text is returned with the data and shown in the dashboard's SQL tab (Figure 5). Parameters are bound by PostgreSQL, never interpolated.

![Net flows with a tooltip](docs/screenshots/flows-tooltip.png)

*Figure 4. Net flows as diverging columns: IDR in above the baseline, IDR out below it. The tooltip shows the exact rupiah amounts and transfer counts for the hovered period.*

![The SQL behind the chart](docs/screenshots/flows-sql.png)

*Figure 5. Every chart panel offers Chart, Table and SQL views. The SQL view shows the exact query that produced the series.*

![Transfers with their postings](docs/screenshots/ledger-entries.png)

*Figure 6. The transfers table. Expanding a settled payout shows its seven postings across five accounts: the hold, then the settlement. USDC and IDR each sum to zero.*

**Visual design.** Inflow and outflow use an aqua/orange pair that passes a colour-vision-deficiency check against the dark panel surface (adjacent CVD Delta E 12.8, normal-vision Delta E 27.4, both above their thresholds). Supply and pool are never plotted on the same chart. Status is always shown with a word as well as a colour, and every chart has a table view and keyboard navigation.

## 7. Evaluation

### 7.1 Automated tests

| Suite | Tests | Scope |
|---|---|---|
| `tests/money.test.ts` | 33 | Parsing (including malformed input), conversions, flooring, fees, both worked examples, backing ratio, formatting, aggregation helpers. |
| `tests/webhook.test.ts` | 8 | Valid, wrong-secret, tampered-body and malformed signatures; the route returns 401 before touching the database. |
| `tests/ledger.int.test.ts` | 23 | Against a real PostgreSQL 16 database, reset before every test. |

The integration suite covers: an unbalanced posting throws and writes nothing; balancing is per currency, not in total; exact balances after a deposit and after both payout outcomes; a wrong paid amount fails without postings; a duplicate webhook is a no-op; a non-pending transaction ignores further events; the same idempotency key, sent concurrently, creates one transaction; a reused key with a different body returns 409; **two parallel withdrawals that each fit alone cannot both succeed**; a 100,000+ USDC inflow settles; a deposit larger than the pool is rejected; pending deposits reserve liquidity; a failed deposit releases its reservation; **two parallel large deposits cannot over-reserve the pool**; withdrawals refill the pool; the pool is funded exactly once; the database rejects `UPDATE` and `DELETE` on ledger entries; and the analytics series agrees with the ledger and the reconciliation report.

Result at the time of writing: 41 of 41 unit tests and 23 of 23 integration tests pass, and `tsc --noEmit` reports no errors.

### 7.2 Replay

`npm run db:history` replays 144 synthetic deposits and withdrawals over 30 days through the production code paths (`createDeposit`, the webhook handler and `createWithdrawal`), using a seeded pseudo-random generator so the history is reproducible. Around 6% of deposits arrive with the wrong amount and around 8% of payouts fail. After the replay:

| Measure | Value |
|---|---|
| Unbalanced transactions | 0 |
| Backing ratio | 100.00% |
| Pool level over the window | between about 139,000 and 245,000 USDC, never above capacity |
| Stuck payouts | 0 |

## 8. Limitations and Threats to Validity

- **Synthetic history.** Replayed transactions have their `Transaction.createdAt` moved into the past after they run. Ledger entries keep their real insert time, because they are append-only. Analytics bucket by the transaction's business time, which is consistent with the replay but differs from entry insert time.
- **FX exposure.** The backing ratio values circulation at the *current* rate, while reserves were collected at each transaction's locked rate. A rate change therefore moves the ratio away from 100% even though no money is missing. This is intended: it makes the exposure visible.
- **Fee rounding.** The fee is `floor(gross * 50 / 10000)`. Flooring the fee favours the user by less than one micro-USDC per conversion, which slightly conflicts with the principle that rounding remainders go to the platform. Rounding the fee up is a one-line change.
- **Reservations never expire.** A deposit that is never paid holds its liquidity indefinitely (see Section 9).
- **Single node, single user, no authentication.** The concurrency guarantees rely on PostgreSQL row locks within one database.
- **Simulated settlement.** "On-chain" is modelled as a ledger account; no blockchain transaction is produced or observed.

## 9. Future Work

- **Quote and reservation expiry.** Give deposits a deadline after which they move to `FAILED` and release their reservation.
- **Transactional outbox for webhooks.** Persist outgoing notifications in the same transaction as the state change and deliver them asynchronously.
- **Real authentication** and per-user authorisation.
- **Multi-currency** support beyond IDR and USDC, with per-pair rates and pools.
- **On-chain settlement.** Reconcile `pool:USDC` against an actual token balance.

## 10. Reproducing the Results

Requirements: Node.js 22, Docker.

```bash
docker compose up -d          # PostgreSQL 16 on host port 5433
cp .env.example .env
npm install
npx prisma migrate dev        # create tables, ledger trigger and checks
npm run db:seed               # system accounts, demo wallet, 250,000 USDC pool
npm run db:history            # optional: 30 days of replayed activity for the charts
npm run dev                   # http://localhost:3000

npm test                      # unit tests
npm run test:integration      # integration tests (uses the separate arus_test database)
```

Main source files:

| Path | Contents |
|---|---|
| `src/lib/money.ts` | All money arithmetic, as pure functions |
| `src/lib/ledger.ts` | `postEntries()` and `getBalance()` |
| `src/lib/postings.ts` | The entries for each step of each flow (the tables in Section 3.3) |
| `src/lib/deposits.ts`, `src/lib/withdrawals.ts` | Creation, locking, idempotency |
| `src/lib/liquidity.ts` | Pool size, reservation query, pool lock |
| `src/lib/webhooks.ts` | Signature verification and event application |
| `src/lib/reconcile.ts`, `src/lib/analytics.ts` | Raw SQL reporting |
| `prisma/migrations/` | Schema plus hand-written triggers and checks |

## References

[1] L. Pacioli. *Summa de arithmetica, geometria, proportioni et proportionalita*. Venice, 1494. (Section *Particularis de computis et scripturis*, the first printed description of double-entry bookkeeping.)

[2] M. Kleppmann. *Designing Data-Intensive Applications*. O'Reilly Media, 2017. Chapter 7, "Transactions".

[3] B. Leach. "Implementing Stripe-like Idempotency Keys in Postgres." brandur.org, 2017.

[4] H. Krawczyk, M. Bellare, R. Canetti. "HMAC: Keyed-Hashing for Message Authentication." RFC 2104, IETF, 1997.

[5] The PostgreSQL Global Development Group. *PostgreSQL 16 Documentation*, Section 13.2 "Transaction Isolation" and Section 13.3 "Explicit Locking".

---

*Arus Rails is an independent demonstration project. It is not affiliated with any bank, payment provider, stablecoin issuer or analytics company.*
