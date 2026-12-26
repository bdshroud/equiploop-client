import { NextResponse, type NextRequest } from "next/server";
import { quoteEstimateRequestSchema } from "@/lib/schemas";
import {
  buildFallbackScopeEstimate,
  computeServerQuote,
  estimateScopeWithLLM,
} from "@/lib/quote-estimator";

const DEFAULT_DURATION_DAYS = 1;

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, message: "Invalid JSON request body" },
      { status: 400 }
    );
  }

  // Strictly validate request payload; extra client-sent totals are stripped by Zod
  const parsed = quoteEstimateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        message: parsed.error.issues[0]?.message ?? "Invalid quote estimation request",
        errors: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const projectBrief = parsed.data.projectBrief;
  const durationDays = parsed.data.durationDays ?? DEFAULT_DURATION_DAYS;
  const locationKm = parsed.data.locationKm;

  try {
    const llmScope = await estimateScopeWithLLM({
      projectBrief,
      durationDays,
      locationKm,
    });
    const fallbackUsed = llmScope === null;
    const scope =
      llmScope ??
      buildFallbackScopeEstimate({
        projectBrief,
        durationDays,
        locationKm,
      });

    // Always compute line items, subtotal, delivery fee, and total server-side from MongoDB rates
    const quote = await computeServerQuote({
      scope,
      durationDays,
      locationKm,
      fallbackUsed,
    });

    return NextResponse.json(quote, { status: 200 });
  } catch (err) {
    console.error("[POST /api/quotes/estimate] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: "Failed to generate job-scope quote estimate",
      },
      { status: 500 }
    );
  }
}
