import { NextResponse } from "next/server";
import { calculateQuote } from "@/lib/pricing/calculateQuote";
import { loadPricingRules } from "@/lib/pricing/loadPricingRules";
import { quoteRequestSchema } from "@/lib/validation/schemas";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const body = await request.json();
  const parsed = quoteRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        errors: parsed.error.issues.map((issue) => ({
          severity: "error",
          code: "QUOTE_REQUEST_INVALID",
          message: issue.message,
          field: issue.path.join(".")
        }))
      },
      { status: 400 }
    );
  }

  const quote = calculateQuote({
    ...parsed.data,
    rules: loadPricingRules()
  });

  return NextResponse.json(quote);
}

