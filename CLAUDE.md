# Arus Rails

A mini stablecoin payment rail. Money flows **in** as IDR (bank transfer to a virtual account) and becomes USDC in the user's wallet. Money flows **out** as USDC redeemed back to IDR and paid to a bank account. Every movement is recorded on a double-entry ledger.

"Arus" means flow/current in Bahasa Indonesia.

## Why this project exists

This is a portfolio project for a junior backend role on a fintech payment rails team. It must show:

- Relational database design and real SQL (Postgres)
- Backend APIs that handle money correctly
- Payments concepts: ledgers, idempotency, PSP webhooks, holds, reversals, reconciliation
- Clean, tested code that a reviewer can read in 10 minutes

Correctness and clarity beat features. Keep scope small and finish each milestone fully before starting the next.

## Stack (pin these versions)

- **Next.js 15** (App Router, TypeScript, Route Handlers for the API)
- **Prisma 6** (`prisma@6` and `@prisma/client@6`). Do not use Prisma 7 or 8: they need driver adapters and a different config, which adds noise to this project.
- **PostgreSQL 16** via `docker-compose.yml`
- **Zod** for request validation
- **Vitest** for tests
- Plain CSS (CSS Modules). No Tailwind, no UI library.

No auth. The app has one seeded demo user. Say so in the README.

## Money rules (never break these)

1. **Never use floats for money.** All amounts are `BigInt` in minor units.
   - IDR: 0 decimals. `Rp1.600.000` is stored as `1600000n`.
   - USDC: 6 decimals ("micro"). `99.5 USDC` is stored as `99500000n`.
2. **Rounding always goes down** (floor), and the leftover stays with the house, never with the user.
3. **Fees are in basis points.** `FEE_BPS = 50` (0.5%). `fee = gross * FEE_BPS / 10000n`.
4. **FX rate** is stored as an integer: IDR per 1 USDC (e.g. `16000n`). The rate is locked on the transaction when it is created and never re-read later.
   - IDR to USDC micro: `floor(idr * 1_000_000n / rate)`
   - USDC micro to IDR: `floor(micro * rate / 1_000_000n)`
5. Put all money math in `src/lib/money.ts` as pure functions with unit tests. Nothing else may do arithmetic on amounts.
6. Format for display only at the edge (UI), with `Intl.NumberFormat("id-ID")` for IDR.

## Ledger rules

- **Double-entry.** Every ledger transaction is a set of entries whose amounts sum to **zero per currency**. Enforce this in one function, `postEntries()`, that throws before writing if any currency does not balance.
- **Signed amounts.** A positive entry increases an account's balance, a negative entry decreases it. An account balance is `SUM(amount)` of its entries.
- **Immutable.** Ledger entries are never updated or deleted. Mistakes are fixed with new reversing entries.
- **Atomic.** Every state change plus its ledger entries happens inside a single `prisma.$transaction`.

### Accounts

| Account | Currency | Meaning |
|---|---|---|
| `world:IDR` | IDR | The outside banking system. Goes negative when IDR flows in. |
| `treasury:IDR` | IDR | IDR reserves held by the platform. |
| `treasury:USDC` | USDC | Issuer account. Its negative balance = all USDC ever issued. |
| `pool:USDC` | USDC | On-chain liquidity pool. A fixed USDC inventory that deposits draw from. |
| `fees:USDC` | USDC | Fee revenue. |
| `pending_payout:USDC` | USDC | Funds on hold while a payout is in flight. |
| `user:<userId>:USDC` | USDC | The user's wallet. |

Seed all system accounts and the demo user's wallet in `prisma/seed.ts`.

### Liquidity pool

Deposits do not mint USDC. They hand it out of a fixed pool (`POOL_SIZE_USDC` = 250,000 USDC in `src/lib/liquidity.ts`), funded once by the seed with a `POOL_FUNDING` transaction: `treasury:USDC −250,000`, `pool:USDC +250,000`.

- A `PENDING` deposit **reserves** its gross USDC. Free liquidity = pool balance − reserved.
- `POST /api/deposits` locks the `pool:USDC` row (`FOR UPDATE`), checks free liquidity, and rejects with 422 `INSUFFICIENT_LIQUIDITY` if the deposit doesn't fit.
- Settled withdrawals return the net USDC to the pool.
- `MAX_DEPOSIT_IDR` is a per-transfer sanity cap (Rp5.000.000.000). The pool is the real limit.

### Inflow (deposit IDR, receive USDC)

Example: user deposits `Rp1.600.000` at rate `16000`, fee 50 bps.
Gross = 100 USDC, fee = 0.5 USDC, user receives 99.5 USDC.

1. `POST /api/deposits` creates a `DEPOSIT` transaction with status `PENDING`, the expected IDR amount, the locked rate, and a fake virtual account number. No ledger entries yet.
2. The mock PSP sends a signed `payment.succeeded` webhook.
3. The webhook handler marks the transaction `COMPLETED` and posts:

| Account | Amount |
|---|---|
| `world:IDR` | −1,600,000 |
| `treasury:IDR` | +1,600,000 |
| `pool:USDC` | −100,000,000 |
| `user:<id>:USDC` | +99,500,000 |
| `fees:USDC` | +500,000 |

If the paid amount does not equal the expected amount, mark the transaction `FAILED` with a reason and post nothing.

### Outflow (redeem USDC, receive IDR)

Example: user withdraws 50 USDC at rate `16000`, fee 50 bps.
Fee = 0.25 USDC, net = 49.75 USDC, payout = `Rp796.000`.

1. `POST /api/withdrawals` checks the balance, creates a `WITHDRAWAL` transaction (`PENDING`, rate locked) and **holds** the funds:

| Account | Amount |
|---|---|
| `user:<id>:USDC` | −50,000,000 |
| `pending_payout:USDC` | +50,000,000 |

2a. Webhook `payout.succeeded` marks it `COMPLETED` and posts:

| Account | Amount |
|---|---|
| `pending_payout:USDC` | −50,000,000 |
| `pool:USDC` | +49,750,000 |
| `fees:USDC` | +250,000 |
| `treasury:IDR` | −796,000 |
| `world:IDR` | +796,000 |

2b. Webhook `payout.failed` marks it `FAILED` and releases the hold:

| Account | Amount |
|---|---|
| `pending_payout:USDC` | −50,000,000 |
| `user:<id>:USDC` | +50,000,000 |

The balance check and the hold must happen in the same database transaction, so two parallel withdrawals cannot overspend. Lock the user's account row (`SELECT ... FOR UPDATE` via `$queryRaw`) or use a serializable transaction.

## Reliability features

### Idempotency

- `POST /api/deposits` and `POST /api/withdrawals` require an `Idempotency-Key` header.
- `Transaction.idempotencyKey` is `@unique`. If the key already exists, return the existing transaction with HTTP 200 and do nothing else.
- If the same key arrives with a different request body, return 409.

### Webhooks

- Endpoint: `POST /api/webhooks/psp`
- The signature is HMAC-SHA256 of the **raw body** with `PSP_WEBHOOK_SECRET`, in header `x-psp-signature`. Verify with `crypto.timingSafeEqual`. Reject with 401 if invalid.
- Store every event in `WebhookEvent` with a unique `eventId`. Duplicate events return 200 and do nothing.
- Allowed status transitions only: `PENDING → COMPLETED` and `PENDING → FAILED`. Anything else is ignored and logged.

### Mock PSP

`src/lib/mock-psp.ts` builds and signs webhook events the same way a real PSP would. The UI's "Simulate" buttons call `POST /api/mock-psp/{event}`, which signs an event and sends it to the real webhook endpoint over HTTP. Keep the mock separate from the real handler so the handler has no idea it's being tested.

### Reconciliation

`GET /api/reconcile` returns:

- `unbalancedTransactions`: any transaction whose entries don't sum to zero per currency (should always be empty)
- `usdcInCirculation`: `-(balance(treasury:USDC) + balance(pool:USDC))`, i.e. issued USDC that has left the pool
- `pool`: pool balance, reserved, available and capacity
- `idrReserves`: `balance(treasury:IDR)`
- `backingRatio`: `idrReserves / (usdcInCirculation * currentRate)` as a display string
- `stuckPayouts`: withdrawals `PENDING` for more than 10 minutes

Write the checks in **raw SQL** with `prisma.$queryRaw` (GROUP BY, SUM, HAVING). This is the part that shows SQL skill, so keep the queries readable and commented.

## Data model (starting point)

```prisma
enum Currency { IDR USDC }
enum TxType   { DEPOSIT WITHDRAWAL }
enum TxStatus { PENDING COMPLETED FAILED }

model User {
  id        String    @id @default(cuid())
  name      String
  accounts  Account[]
  createdAt DateTime  @default(now())
}

model Account {
  id       String        @id @default(cuid())
  code     String        @unique   // e.g. "treasury:IDR", "user:<id>:USDC"
  currency Currency
  userId   String?
  user     User?         @relation(fields: [userId], references: [id])
  entries  LedgerEntry[]
}

model Transaction {
  id             String        @id @default(cuid())
  type           TxType
  status         TxStatus      @default(PENDING)
  userId         String
  idempotencyKey String        @unique
  requestHash    String        // sha256 of the request body, for the 409 check
  amountIdr      BigInt        // expected IDR in (deposit) or IDR out (withdrawal)
  amountUsdc     BigInt        // gross USDC
  feeUsdc        BigInt
  rateIdrPerUsdc BigInt        // locked at creation
  virtualAccount String?       // deposits
  bankAccount    String?       // withdrawals
  failureReason  String?
  entries        LedgerEntry[]
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt
  @@index([userId, createdAt])
  @@index([status, createdAt])
}

model LedgerEntry {
  id            String      @id @default(cuid())
  transactionId String
  transaction   Transaction @relation(fields: [transactionId], references: [id])
  accountId     String
  account       Account     @relation(fields: [accountId], references: [id])
  amount        BigInt      // signed, minor units of the account's currency
  createdAt     DateTime    @default(now())
  @@index([accountId])
  @@index([transactionId])
}

model WebhookEvent {
  id         String   @id @default(cuid())
  eventId    String   @unique
  type       String
  payload    Json
  receivedAt DateTime @default(now())
}
```

BigInt does not serialize to JSON. Convert to strings in one helper (`src/lib/serialize.ts`) at the API boundary.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me` | Demo user, USDC balance, current rate |
| POST | `/api/deposits` | Start an inflow `{ amountIdr }` |
| POST | `/api/withdrawals` | Start an outflow `{ amountUsdc, bankAccount }` |
| GET | `/api/transactions` | Recent transactions with their entries |
| POST | `/api/webhooks/psp` | Real webhook handler |
| POST | `/api/mock-psp/[event]` | Simulate `payment.succeeded`, `payout.succeeded`, `payout.failed` |
| GET | `/api/reconcile` | Treasury and integrity report |
| GET | `/api/analytics/flows?range=24h\|7d\|30d\|90d` | Time series for the dashboard charts (raw SQL; returns its query text) |

Validate every body with Zod. Amounts arrive as strings (`"1600000"`, `"50.25"`) and are parsed into BigInt by `money.ts`. Errors return `{ error: { code, message } }`.

## UI (one page, `/`)

- **Header:** wallet balance (USDC), current rate, "Demo mode" badge
- **Inflow card:** IDR amount input, a preview of USDC to receive and the fee, a Deposit button. After creating a deposit, show the VA number and a "Simulate bank payment" button.
- **Outflow card:** USDC amount and bank account inputs, a preview of the IDR payout, a Withdraw button. Pending withdrawals show "Simulate success" and "Simulate failure".
- **Treasury panel:** IDR reserves, USDC in circulation, backing ratio, fee revenue, an integrity status light (green when `unbalancedTransactions` is empty)
- **Transactions table:** type, status badge, amounts, time. Clicking a row expands its ledger entries.

Keep it clean and calm. Generate a fresh idempotency key per form submission with `crypto.randomUUID()`.

## Tests

- `money.test.ts`: conversions, fees, rounding, the two worked examples above, parsing of bad input
- `ledger.test.ts` (integration, real Postgres): an unbalanced `postEntries` throws; deposit then webhook gives exact balances; withdrawal success; withdrawal failure releases the hold; a duplicate webhook is a no-op; the same idempotency key twice creates one transaction; two parallel withdrawals cannot overspend
- `webhook.test.ts`: bad signature returns 401, valid signature passes

Integration tests use a separate `DATABASE_URL_TEST` and reset the DB before each file.

## Build order

Do one milestone at a time. After each one, run the tests and typecheck, and stop so I can review and commit.

1. Scaffold: Next.js, Prisma 6, docker-compose, `.env.example`, Vitest. `npm run dev` works.
2. Schema, migration, seed.
3. `money.ts` with unit tests.
4. `ledger.ts` (`postEntries`, `getBalance`) with integration tests.
5. Deposit flow: API, webhook handler, mock PSP, idempotency.
6. Withdrawal flow: hold, success, failure, concurrency test.
7. Reconciliation endpoint with raw SQL.
8. UI.
9. README: what it is, a flow diagram (Mermaid), the ledger tables above, design decisions, how to run, what I would add next (real auth, a quote expiry, an outbox for webhooks, multi-currency).

## Commands

```bash
docker compose up -d          # Postgres on host port 5433 (5432 is often taken by a local Postgres)
cp .env.example .env
npm install
npx prisma migrate dev        # create tables
npm run db:seed               # demo user + system accounts
npm run db:history            # optional: 30 days of demo activity, replayed through the real code paths
npm run dev
npm test                      # unit
npm run test:integration      # needs Postgres
```

## Working style

- I'm learning, so explain non-obvious decisions in short comments, especially anything about money or concurrency.
- Small files, small functions, explicit names. No clever abstractions.
- Don't add dependencies without asking.
- Never invent a real company's branding. This is a demo, and the README says so.
