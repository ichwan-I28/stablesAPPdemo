import { handleErrors } from "@/lib/http";
import { reconcile } from "@/lib/reconcile";
import { jsonResponse } from "@/lib/serialize";

export const dynamic = "force-dynamic";

export function GET() {
  return handleErrors(async () => jsonResponse(await reconcile()));
}
