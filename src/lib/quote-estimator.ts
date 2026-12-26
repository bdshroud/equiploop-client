import type { Collection, Document, Filter, ObjectId } from "mongodb";
import { getMongoClient } from "@/lib/auth";
import {
  EQUIPMENT_CATEGORIES,
  llmQuoteEstimateSchema,
  type LlmQuoteEstimate,
} from "@/lib/schemas";
import { buildQuoteLineItem, calculateQuoteTotals } from "@/lib/pricing";
import { escapeRegex } from "@/lib/recommender";
import type { EquipmentCategory, QuoteEstimateResponse, QuoteLineItem } from "@/types";

const DEFAULT_LLM_API_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_LLM_MODEL = "gpt-4o-mini";
const DEFAULT_LLM_TIMEOUT_MS = 8000;
const MAX_LINE_ITEMS = 3;

interface LlmChatChoice {
  message?: {
    content?: string | null;
  };
}

interface LlmChatCompletionResponse {
  choices?: LlmChatChoice[];
}

interface EquipmentPriceDoc extends Document {
  _id: ObjectId;
  title?: string;
  equipmentName?: string;
  category?: string;
  pricePerDay?: number;
  rentalPrice?: number;
  images?: string[];
  status?: string;
  availability?: boolean;
  rating?: number;
  totalBookings?: number;
}

const SCOPE_CATEGORY_RULES: ReadonlyArray<{
  category: EquipmentCategory;
  terms: readonly string[];
  attachments: readonly string[];
  hoursPerDay: number;
}> = [
  {
    category: "Construction Equipment",
    terms: [
      "concrete",
      "driveway",
      "foundation",
      "slab",
      "trench",
      "grading",
      "excavate",
      "excavator",
      "demolition",
      "backyard",
      "site",
      "compact",
      "mixer",
      "scaffolding",
    ],
    attachments: ["Hydraulic breaker", "Plate compactor", "18-in trenching bucket"],
    hoursPerDay: 7,
  },
  {
    category: "Heavy Machinery",
    terms: [
      "heavy",
      "earthmoving",
      "excavator",
      "bulldozer",
      "backhoe",
      "skid",
      "loader",
      "quarry",
      "road",
      "deep",
      "tons",
    ],
    attachments: ["Hydraulic grapple", "Quick-attach coupler", "Grading blade"],
    hoursPerDay: 8,
  },
  {
    category: "Power Tools",
    terms: [
      "drill",
      "saw",
      "grind",
      "grinder",
      "cut",
      "breaker",
      "hammer",
      "renovation",
      "wood",
      "tile",
      "repair",
    ],
    attachments: ["Diamond concrete blade", "Dust extraction shroud", "Spare battery pack"],
    hoursPerDay: 5,
  },
  {
    category: "Material Handling",
    terms: ["lift", "scissor", "forklift", "warehouse", "ceiling", "pallet", "hoist", "indoor", "hvac"],
    attachments: ["Platform extension deck", "Fall-arrest harness kit", "Non-marking tire covers"],
    hoursPerDay: 6,
  },
  {
    category: "Generators & Power",
    terms: ["generator", "power", "backup", "watt", "outage", "off-grid", "inverter", "remote"],
    attachments: ["Heavy-duty 50A spider box", "100 ft twist-lock extension cord", "Fuel transfer siphon"],
    hoursPerDay: 8,
  },
  {
    category: "Event Equipment",
    terms: ["event", "wedding", "concert", "stage", "sound", "audio", "speaker", "pa", "party", "summit"],
    attachments: ["Wireless microphone kit", "XLR snake & patch cables", "Tripod speaker stands"],
    hoursPerDay: 6,
  },
  {
    category: "Photography Equipment",
    terms: ["camera", "film", "shoot", "video", "cinema", "photo", "lighting", "lens", "production"],
    attachments: ["V-mount battery kit", "24-70mm f/2.8 lens", "Carbon fiber fluid tripod"],
    hoursPerDay: 8,
  },
  {
    category: "Agriculture Equipment",
    terms: ["farm", "tractor", "pasture", "mow", "lawn", "landscaping", "tree", "chipper", "soil", "acre"],
    attachments: ["Front-end loader bucket", "Rear rotary cutter", "Box blade attachment"],
    hoursPerDay: 7,
  },
  {
    category: "Vehicles & Transportation",
    terms: ["haul", "truck", "dump", "flatbed", "transport", "debris", "delivery", "material", "trailer"],
    attachments: ["Heavy-duty ratchet straps", "Steel loading ramps", "Cab debris tarp"],
    hoursPerDay: 6,
  },
  {
    category: "Electronics",
    terms: ["thermal", "inspection", "electrical", "substation", "diagnostic", "sensor", "meter"],
    attachments: ["Spare Li-Ion batteries", "Waterproof Pelican case", "Calibration probe set"],
    hoursPerDay: 5,
  },
];

function getDbName(): string {
  return process.env.DB_NAME || "equiploop";
}

function getTimeoutMs(): number {
  const raw = process.env.LLM_TIMEOUT_MS;
  if (!raw) return DEFAULT_LLM_TIMEOUT_MS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 500 || parsed > 60000) {
    return DEFAULT_LLM_TIMEOUT_MS;
  }
  return parsed;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function buildQuoteSystemPrompt(): string {
  return [
    "You are EquipLoop's commercial equipment job-scope estimator.",
    "Given a customer's project brief, planned rental duration (days), and optional delivery distance (km), estimate the job scope.",
    "Do NOT invent or return prices or totals—the server computes all pricing from MongoDB rates.",
    `Valid EquipLoop categories: ${EQUIPMENT_CATEGORIES.join(", ")}.`,
    "Return ONLY a single strict JSON object matching this exact shape (no markdown, no extra keys):",
    "{",
    '  "recommendedCategories": string[],  // 1-3 matching categories from the valid list above',
    '  "estimatedOperatingHours": number,  // realistic total machine operating hours (> 0)',
    '  "suggestedAttachments": string[],   // 1-5 useful attachments or accessories',
    '  "deliveryWindowNote": string,       // concise scheduling/delivery note (1 sentence)',
    '  "scopeSummary": string              // concise 1-2 sentence summary of the recommended scope',
    "}",
  ].join("\n");
}

/**
 * Calls the configurable OpenAI-compatible LLM endpoint to estimate job scope.
 * Never returns prices; returns null if unconfigured, timed out, or invalid.
 */
export async function estimateScopeWithLLM(params: {
  projectBrief: string;
  durationDays: number;
  locationKm?: number;
}): Promise<LlmQuoteEstimate | null> {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const endpoint = (process.env.LLM_API_URL?.trim() || DEFAULT_LLM_API_URL).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL;
  const timeoutMs = getTimeoutMs();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const details = [
    `Project brief: "${params.projectBrief}"`,
    `Planned duration: ${params.durationDays} day(s)`,
    params.locationKm !== undefined && params.locationKm > 0
      ? `Delivery distance from depot: ${params.locationKm} km`
      : "Fulfillment: Pickup or local delivery distance not specified",
  ].join("\n");

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.15,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: buildQuoteSystemPrompt() },
          { role: "user", content: details },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.warn(`[QuoteEstimator] LLM endpoint returned HTTP ${response.status}`);
      return null;
    }

    const payload = (await response.json()) as LlmChatCompletionResponse;
    const rawContent = payload.choices?.[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      console.warn("[QuoteEstimator] LLM returned empty content");
      return null;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stripJsonCodeFences(rawContent));
    } catch {
      console.warn("[QuoteEstimator] LLM returned non-JSON content");
      return null;
    }

    const validated = llmQuoteEstimateSchema.safeParse(parsedJson);
    if (!validated.success) {
      console.warn(
        "[QuoteEstimator] LLM JSON failed Zod validation:",
        validated.error.issues.map((issue) => issue.message).join("; ")
      );
      return null;
    }

    const canonicalMap = new Map<string, EquipmentCategory>(
      EQUIPMENT_CATEGORIES.map((category) => [category.toLowerCase(), category])
    );
    const normalizedCategories = validated.data.recommendedCategories
      .map((cat) => canonicalMap.get(cat.toLowerCase()))
      .filter((cat): cat is EquipmentCategory => cat !== undefined);

    return {
      ...validated.data,
      recommendedCategories:
        normalizedCategories.length > 0 ? normalizedCategories : ["Construction Equipment"],
      estimatedOperatingHours: Math.round(validated.data.estimatedOperatingHours * 10) / 10,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      console.warn(`[QuoteEstimator] LLM request timed out after ${timeoutMs}ms`);
    } else {
      console.warn(
        "[QuoteEstimator] LLM request failed:",
        err instanceof Error ? err.message : "Unknown error"
      );
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic fallback when the LLM endpoint is unconfigured, fails, or times out.
 */
export function buildFallbackScopeEstimate(params: {
  projectBrief: string;
  durationDays: number;
  locationKm?: number;
}): LlmQuoteEstimate {
  const lower = params.projectBrief.toLowerCase();

  const scored = SCOPE_CATEGORY_RULES.map((rule) => {
    const score = rule.terms.reduce((acc, term) => (lower.includes(term) ? acc + 1 : acc), 0);
    return { rule, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  const selectedRules =
    scored.length > 0
      ? scored.slice(0, 2).map((entry) => entry.rule)
      : [SCOPE_CATEGORY_RULES[0]];

  const recommendedCategories = selectedRules.map((r) => r.category);
  const avgHoursPerDay =
    selectedRules.reduce((sum, r) => sum + r.hoursPerDay, 0) / selectedRules.length;
  const estimatedOperatingHours = Math.round(avgHoursPerDay * params.durationDays);

  const attachmentsSet = new Set<string>();
  for (const rule of selectedRules) {
    for (const att of rule.attachments.slice(0, 2)) {
      attachmentsSet.add(att);
    }
  }

  const deliveryWindowNote =
    params.locationKm !== undefined && params.locationKm > 40
      ? `Allow a 3–4 hour regional dispatch window for ${params.locationKm} km transport; morning drop-off recommended.`
      : params.locationKm !== undefined && params.locationKm > 0
        ? `Standard 2-hour local delivery window (${params.locationKm} km from depot) with same-week scheduling.`
        : "Available for depot pickup starting next business morning or scheduled job-site dispatch.";

  const scopeSummary = `Estimated ${params.durationDays}-day scope covering ${recommendedCategories.join(
    " and "
  )} (~${estimatedOperatingHours} operating hours) using rule-based matching on your project brief.`;

  return {
    recommendedCategories,
    estimatedOperatingHours,
    suggestedAttachments: Array.from(attachmentsSet).slice(0, 5),
    deliveryWindowNote,
    scopeSummary,
  };
}

/**
 * Fetches matching Approved & available equipment from MongoDB and computes
 * authoritative line items, subtotal, delivery fee, and total server-side.
 */
export async function computeServerQuote(params: {
  scope: LlmQuoteEstimate;
  durationDays: number;
  locationKm?: number;
  fallbackUsed: boolean;
}): Promise<QuoteEstimateResponse> {
  const collection: Collection<EquipmentPriceDoc> = getMongoClient()
    .db(getDbName())
    .collection<EquipmentPriceDoc>("equipment");

  const lineItems: QuoteLineItem[] = [];
  const seenIds = new Set<string>();

  // Pick the highest-rated available item from each recommended category first
  for (const category of params.scope.recommendedCategories) {
    if (lineItems.length >= MAX_LINE_ITEMS) break;

    const query: Filter<EquipmentPriceDoc> = {
      status: "Approved",
      availability: true,
      category: { $regex: new RegExp(`^${escapeRegex(category)}$`, "i") },
    };

    const doc = await collection
      .find(query)
      .sort({ rating: -1, totalBookings: -1, pricePerDay: 1 })
      .limit(1)
      .next();

    if (doc && !seenIds.has(doc._id.toString())) {
      seenIds.add(doc._id.toString());
      const resolvedCategory = EQUIPMENT_CATEGORIES.includes(
        doc.category as EquipmentCategory
      )
        ? (doc.category as EquipmentCategory)
        : "Construction Equipment";

      lineItems.push(
        buildQuoteLineItem({
          equipmentId: doc._id.toString(),
          title: doc.title || doc.equipmentName || "Commercial Machinery",
          category: resolvedCategory,
          dailyRate: Number(doc.pricePerDay ?? doc.rentalPrice ?? 0),
          durationDays: params.durationDays,
          quantity: 1,
          imageUrl: Array.isArray(doc.images) && doc.images.length > 0 ? doc.images[0] : "",
        })
      );
    }
  }

  // If fewer than 1 item matched, fall back to top Approved available catalog item
  if (lineItems.length === 0) {
    const fallbackDocs = await collection
      .find({ status: "Approved", availability: true })
      .sort({ rating: -1, totalBookings: -1 })
      .limit(2)
      .toArray();

    for (const doc of fallbackDocs) {
      const resolvedCategory = EQUIPMENT_CATEGORIES.includes(
        doc.category as EquipmentCategory
      )
        ? (doc.category as EquipmentCategory)
        : "Construction Equipment";

      lineItems.push(
        buildQuoteLineItem({
          equipmentId: doc._id.toString(),
          title: doc.title || doc.equipmentName || "Commercial Machinery",
          category: resolvedCategory,
          dailyRate: Number(doc.pricePerDay ?? doc.rentalPrice ?? 0),
          durationDays: params.durationDays,
          quantity: 1,
          imageUrl: Array.isArray(doc.images) && doc.images.length > 0 ? doc.images[0] : "",
        })
      );
    }
  }

  const { subtotal, estimatedDeliveryFee, estimatedTotal } = calculateQuoteTotals(
    lineItems,
    params.locationKm
  );

  return {
    scopeSummary: params.scope.scopeSummary,
    estimatedOperatingHours: params.scope.estimatedOperatingHours,
    suggestedAttachments: params.scope.suggestedAttachments,
    deliveryWindowNote: params.scope.deliveryWindowNote,
    lineItems,
    subtotal,
    estimatedDeliveryFee,
    estimatedTotal,
    recommendedCategories: params.scope.recommendedCategories,
    durationDays: params.durationDays,
    locationKm: params.locationKm ?? null,
    fallbackUsed: params.fallbackUsed,
  };
}
