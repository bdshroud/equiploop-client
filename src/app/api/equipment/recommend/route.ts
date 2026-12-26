import { NextResponse, type NextRequest } from "next/server";
import { recommendRequestSchema } from "@/lib/schemas";
import {
  buildFallbackRecommendation,
  extractFiltersWithLLM,
  findRecommendedEquipment,
  getUnavailableEquipmentIds,
} from "@/lib/recommender";
import type {
  EquipmentRecommendDateRange,
  EquipmentRecommendResponse,
} from "@/types";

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

  const parsed = recommendRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        message: parsed.error.issues[0]?.message ?? "Invalid recommendation request",
        errors: parsed.error.issues.map((issue) => issue.message),
      },
      { status: 400 }
    );
  }

  const { query, startDate, endDate } = parsed.data;
  const dateRange: EquipmentRecommendDateRange | undefined =
    startDate && endDate ? { startDate, endDate } : undefined;

  try {
    const llmResult = await extractFiltersWithLLM(query, dateRange);
    const fallbackUsed = llmResult === null;
    const recommendation = llmResult ?? buildFallbackRecommendation(query);

    const extractedFilters = {
      categories: recommendation.categories,
      maxDailyRate: recommendation.maxDailyRate,
      powerType: recommendation.powerType,
      keywords: recommendation.keywords,
    };

    const unavailableIds = dateRange
      ? await getUnavailableEquipmentIds(dateRange.startDate, dateRange.endDate)
      : [];

    const results = await findRecommendedEquipment(extractedFilters, unavailableIds);

    const responsePayload: EquipmentRecommendResponse = {
      reasoning: recommendation.reasoning,
      extractedFilters,
      results,
      fallbackUsed,
      ...(dateRange ? { dateRange } : {}),
    };

    return NextResponse.json(responsePayload, { status: 200 });
  } catch (err) {
    console.error("[POST /api/equipment/recommend] Error:", err);
    return NextResponse.json(
      {
        success: false,
        message: "Failed to generate equipment recommendations",
      },
      { status: 500 }
    );
  }
}
