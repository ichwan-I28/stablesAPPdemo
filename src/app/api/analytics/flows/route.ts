import { NextRequest } from "next/server";
import { z } from "zod";
import { FLOW_SERIES_SQL, RANGES, getFlowSeries } from "@/lib/analytics";
import { AppError } from "@/lib/errors";
import { handleErrors } from "@/lib/http";
import { jsonResponse } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const rangeSchema = z.enum(Object.keys(RANGES) as [keyof typeof RANGES, ...(keyof typeof RANGES)[]]);

export function GET(request: NextRequest) {
  return handleErrors(async () => {
    const parsed = rangeSchema.safeParse(request.nextUrl.searchParams.get("range") ?? "30d");
    if (!parsed.success) {
      throw new AppError(400, "INVALID_RANGE", `range must be one of ${Object.keys(RANGES).join(", ")}.`);
    }
    const range = parsed.data;
    const buckets = await getFlowSeries(range);
    return jsonResponse({ range, stride: RANGES[range].stride, buckets, sql: FLOW_SERIES_SQL });
  });
}
