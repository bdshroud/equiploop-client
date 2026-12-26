import { ObjectId, type Collection, type Document, type Filter } from "mongodb";
import { getMongoClient } from "@/lib/auth";
import {
  EQUIPMENT_CATEGORIES,
  llmRecommendationSchema,
  type LlmRecommendation,
} from "@/lib/schemas";
import type {
  Equipment,
  EquipmentRecommendDateRange,
  RecommendedFilters,
} from "@/types";

const DEFAULT_LLM_API_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_LLM_MODEL = "gpt-4o-mini";
const DEFAULT_LLM_TIMEOUT_MS = 8000;
const AVAILABILITY_REQUEST_TIMEOUT_MS = 3000;
const MAX_RESULTS = 12;
const CANDIDATE_SCAN_LIMIT = 60;
const BLOCKING_BOOKING_STATUSES = ["Confirmed", "Active"] as const;

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "day",
  "days",
  "for",
  "from",
  "get",
  "i",
  "in",
  "into",
  "is",
  "it",
  "job",
  "looking",
  "max",
  "me",
  "my",
  "need",
  "needs",
  "of",
  "on",
  "or",
  "per",
  "rent",
  "rental",
  "some",
  "that",
  "the",
  "this",
  "to",
  "under",
  "up",
  "use",
  "want",
  "week",
  "weekly",
  "with",
  "work",
]);

const CATEGORY_HINTS: ReadonlyArray<{
  category: (typeof EQUIPMENT_CATEGORIES)[number];
  terms: readonly string[];
}> = [
  {
    category: "Construction Equipment",
    terms: [
      "concrete",
      "driveway",
      "excavator",
      "skid",
      "steer",
      "trench",
      "trencher",
      "compactor",
      "mixer",
      "scaffolding",
      "demolition",
      "backyard",
      "foundation",
      "grading",
      "construction",
    ],
  },
  {
    category: "Heavy Machinery",
    terms: [
      "excavator",
      "bulldozer",
      "backhoe",
      "skid",
      "loader",
      "trencher",
      "heavy",
      "quarry",
      "earthmoving",
      "crane",
    ],
  },
  {
    category: "Power Tools",
    terms: [
      "drill",
      "saw",
      "grinder",
      "hammer",
      "planer",
      "sander",
      "router",
      "breaker",
      "wrench",
      "tool",
      "concrete",
    ],
  },
  {
    category: "Generators & Power",
    terms: ["generator", "inverter", "power", "watt", "backup", "distribution"],
  },
  {
    category: "Material Handling",
    terms: ["scissor", "lift", "forklift", "pallet", "hoist", "warehouse", "jack", "reach"],
  },
  {
    category: "Photography Equipment",
    terms: ["camera", "lens", "cinema", "photo", "video", "tripod", "lighting", "shoot", "film"],
  },
  {
    category: "Event Equipment",
    terms: ["speaker", "pa", "audio", "sound", "concert", "wedding", "stage", "projector", "event", "mixer"],
  },
  {
    category: "Agriculture Equipment",
    terms: ["tractor", "mower", "pasture", "farm", "agriculture", "landscaping", "lawn", "chipper", "aerator"],
  },
  {
    category: "Vehicles & Transportation",
    terms: ["truck", "dump", "flatbed", "van", "trailer", "haul", "transport", "vehicle", "pickup"],
  },
  {
    category: "Electronics",
    terms: ["thermal", "flir", "sensor", "inspection", "inverter", "meter", "electronics"],
  },
];

const POWER_TYPE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "Diesel", regex: /\bdiesel\b/i },
  { label: "Electric", regex: /\b(electric|corded|zero-emission|indoor)\b/i },
  { label: "Battery", regex: /\b(battery|cordless|lithium|lithium-ion)\b/i },
  { label: "Gasoline", regex: /\b(gasoline|petrol|gas-powered|\bgas\b)\b/i },
  { label: "Hybrid", regex: /\bhybrid\b/i },
  { label: "Hydraulic", regex: /\bhydraulic\b/i },
];

interface LlmChatChoice {
  message?: {
    content?: string | null;
  };
}

interface LlmChatCompletionResponse {
  choices?: LlmChatChoice[];
}

interface AvailabilityApiResponse {
  success?: boolean;
  data?: {
    unavailableEquipmentIds?: unknown;
  };
}

interface EquipmentDocument extends Document {
  _id: ObjectId;
  title?: string;
  equipmentName?: string;
  category?: string;
  rentalType?: string;
  rentalPrice?: number;
  pricePerDay?: number;
  availableQuantity?: number;
  securityDeposit?: number;
  condition?: string;
  brand?: string;
  model?: string;
  rentalTerms?: string;
  description?: string;
  images?: string[];
  specifications?: Record<string, string>;
  location?: {
    city?: string;
    state?: string;
    address?: string;
  };
  availability?: boolean;
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  status?: string;
  isFeatured?: boolean;
  rating?: number;
  totalReviews?: number;
  totalBookings?: number;
  createdAt?: string;
  updatedAt?: string;
}

function getDbName(): string {
  return process.env.DB_NAME || "equiploop";
}

function getServerApiBaseUrl(): string {
  const rawUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000";
  return rawUrl.endsWith("/api")
    ? rawUrl
    : `${rawUrl.replace(/\/+$/, "")}/api`;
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

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function buildSystemPrompt(): string {
  return [
    "You are EquipLoop's commercial equipment rental search assistant.",
    "Given a user's natural-language job description and optional rental date range, extract structured catalog search filters.",
    `Valid EquipLoop categories: ${EQUIPMENT_CATEGORIES.join(", ")}.`,
    "Return ONLY a single strict JSON object matching this exact shape (no markdown, no extra keys):",
    "{",
    '  "categories": string[],       // 0-3 matching categories from the valid list above',
    '  "maxDailyRate": number | null, // daily budget ceiling in USD, or null if unspecified',
    '  "powerType": string | null,    // e.g. "Diesel", "Electric", "Battery", "Gasoline", or null',
    '  "keywords": string[],          // 1-6 concise equipment/task keywords (e.g. "mini excavator", "concrete", "compact")',
    '  "reasoning": string            // 1-2 concise sentences explaining why these filters/equipment fit the job',
    "}",
  ].join("\n");
}

/**
 * Calls a configurable OpenAI-compatible LLM endpoint (LLM_API_URL, LLM_API_KEY, LLM_MODEL)
 * with a strict timeout and validates the returned JSON with Zod.
 * Returns null if unconfigured, timed out, or invalid so callers can fall back gracefully.
 */
export async function extractFiltersWithLLM(
  query: string,
  dateRange?: EquipmentRecommendDateRange
): Promise<LlmRecommendation | null> {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) {
    return null;
  }

  const endpoint = (process.env.LLM_API_URL?.trim() || DEFAULT_LLM_API_URL).replace(/\/+$/, "");
  const model = process.env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL;
  const timeoutMs = getTimeoutMs();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const userContent = dateRange
    ? `Job / equipment request: "${query}"\nRequested rental dates: ${dateRange.startDate} to ${dateRange.endDate}`
    : `Job / equipment request: "${query}"`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: buildSystemPrompt() },
          { role: "user", content: userContent },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      console.warn(`[Recommender] LLM endpoint returned HTTP ${response.status}`);
      return null;
    }

    const payload = (await response.json()) as LlmChatCompletionResponse;
    const rawContent = payload.choices?.[0]?.message?.content;
    if (typeof rawContent !== "string" || !rawContent.trim()) {
      console.warn("[Recommender] LLM returned empty message content");
      return null;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(stripJsonCodeFences(rawContent));
    } catch {
      console.warn("[Recommender] LLM returned non-JSON content");
      return null;
    }

    const validated = llmRecommendationSchema.safeParse(parsedJson);
    if (!validated.success) {
      console.warn(
        "[Recommender] LLM JSON failed Zod validation:",
        validated.error.issues.map((issue) => issue.message).join("; ")
      );
      return null;
    }

    // Filter categories to canonical list when possible to avoid drift
    const canonicalSet = new Map<string, string>(
      EQUIPMENT_CATEGORIES.map((category) => [category.toLowerCase(), category])
    );
    const normalizedCategories = validated.data.categories
      .map((cat) => canonicalSet.get(cat.toLowerCase()) ?? cat)
      .filter((cat, idx, arr) => arr.indexOf(cat) === idx);

    return {
      ...validated.data,
      categories: normalizedCategories,
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      console.warn(`[Recommender] LLM request timed out after ${timeoutMs}ms`);
    } else {
      console.warn(
        "[Recommender] LLM request failed:",
        err instanceof Error ? err.message : "Unknown error"
      );
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractBudgetFromQuery(query: string): number | null {
  const budgetMatch = query.match(
    /(?:under|below|max|maximum|budget|up to|<=?)\s*\$?\s*(\d{2,5})(?:\s*\/?\s*(?:day|daily|d))?/i
  );
  if (!budgetMatch) return null;
  const amount = Number.parseFloat(budgetMatch[1]);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function extractPowerTypeFromQuery(query: string): string | null {
  for (const entry of POWER_TYPE_PATTERNS) {
    if (entry.regex.test(query)) {
      return entry.label;
    }
  }
  return null;
}

function extractKeywordsFromQuery(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/\b\d+\s*-?\s*(?:day|days|week|weeks|month|months|hr|hour|hours)\b/g, " ")
    .replace(/\$?\d+(?:\.\d+)?/g, " ")
    .replace(/[^a-z0-9\s-]/g, " ");

  const tokens = cleaned
    .split(/\s+/)
    .map((token) => token.replace(/^-+|-+$/g, ""))
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));

  return Array.from(new Set(tokens)).slice(0, 8);
}

function inferCategoriesFromKeywords(keywords: string[]): string[] {
  const scoreMap = new Map<string, number>();

  for (const hint of CATEGORY_HINTS) {
    let score = 0;
    for (const kw of keywords) {
      if (hint.terms.some((term) => term === kw || kw.includes(term) || term.includes(kw))) {
        score += 1;
      }
    }
    if (score > 0) {
      scoreMap.set(hint.category, score);
    }
  }

  return Array.from(scoreMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([category]) => category);
}

/**
 * Deterministic keyword-based fallback used whenever the LLM endpoint is
 * unconfigured, fails, times out, or returns invalid JSON.
 */
export function buildFallbackRecommendation(query: string): LlmRecommendation {
  const keywords = extractKeywordsFromQuery(query);
  const categories = inferCategoriesFromKeywords(keywords);
  const maxDailyRate = extractBudgetFromQuery(query);
  const powerType = extractPowerTypeFromQuery(query);

  const summaryParts: string[] = [];
  if (categories.length > 0) {
    summaryParts.push(categories.join(" & "));
  }
  if (powerType) {
    summaryParts.push(`${powerType.toLowerCase()}-powered`);
  }
  if (maxDailyRate !== null) {
    summaryParts.push(`up to $${maxDailyRate}/day`);
  }

  const reasoning =
    summaryParts.length > 0
      ? `Matched available catalog listings using keyword search for ${summaryParts.join(", ")} equipment related to your job description.`
      : `Matched available catalog listings using keyword search for "${query.slice(0, 80)}".`;

  return {
    categories,
    maxDailyRate,
    powerType,
    keywords,
    reasoning,
  };
}

/**
 * Reuses the Express server's GET /api/equipment/availability endpoint (backed by
 * equiploop-server/src/utils/availability.js) and falls back to the identical
 * MongoDB bookings overlap query if the server is unreachable.
 */
export async function getUnavailableEquipmentIds(
  startDate: string,
  endDate: string
): Promise<string[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AVAILABILITY_REQUEST_TIMEOUT_MS);

  try {
    const params = new URLSearchParams({ startDate, endDate });
    const response = await fetch(`${getServerApiBaseUrl()}/equipment/availability?${params.toString()}`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });

    if (response.ok) {
      const payload = (await response.json()) as AvailabilityApiResponse;
      const ids = payload.data?.unavailableEquipmentIds;
      if (Array.isArray(ids)) {
        return ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
      }
    }
  } catch (err) {
    console.warn(
      "[Recommender] Availability API unreachable; using direct bookings overlap check:",
      err instanceof Error ? err.message : "Unknown error"
    );
  } finally {
    clearTimeout(timer);
  }

  // Exact mirror of equiploop-server/src/utils/availability.js
  const bookingsCollection = getMongoClient().db(getDbName()).collection("bookings");
  const ids = await bookingsCollection.distinct("equipmentId", {
    status: { $in: [...BLOCKING_BOOKING_STATUSES] },
    $or: [{ startDate: { $lte: endDate }, endDate: { $gte: startDate } }],
  });

  return ids.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
}

function buildPowerTypeCondition(powerType: string): Filter<EquipmentDocument> {
  const pattern = escapeRegex(powerType);
  return {
    $or: [
      { title: { $regex: pattern, $options: "i" } },
      { description: { $regex: pattern, $options: "i" } },
      { "specifications.Fuel": { $regex: pattern, $options: "i" } },
      { "specifications.Fuel Type": { $regex: pattern, $options: "i" } },
      { "specifications.Power": { $regex: pattern, $options: "i" } },
      { "specifications.Power Source": { $regex: pattern, $options: "i" } },
      { "specifications.Engine": { $regex: pattern, $options: "i" } },
      { "specifications.Battery": { $regex: pattern, $options: "i" } },
      { "specifications.Drive": { $regex: pattern, $options: "i" } },
    ],
  };
}

function buildKeywordConditions(keywords: string[]): Filter<EquipmentDocument>[] {
  return keywords.map((keyword) => {
    const pattern = escapeRegex(keyword);
    return {
      $or: [
        { title: { $regex: pattern, $options: "i" } },
        { equipmentName: { $regex: pattern, $options: "i" } },
        { description: { $regex: pattern, $options: "i" } },
        { category: { $regex: pattern, $options: "i" } },
        { brand: { $regex: pattern, $options: "i" } },
        { model: { $regex: pattern, $options: "i" } },
        { "specifications.Fuel": { $regex: pattern, $options: "i" } },
        { "specifications.Fuel Type": { $regex: pattern, $options: "i" } },
        { "specifications.Power": { $regex: pattern, $options: "i" } },
        { "specifications.Power Source": { $regex: pattern, $options: "i" } },
        { "specifications.Engine": { $regex: pattern, $options: "i" } },
      ],
    };
  });
}

function buildBaseFilter(
  filters: RecommendedFilters,
  unavailableIds: string[]
): Filter<EquipmentDocument> {
  const base: Filter<EquipmentDocument> = {
    status: "Approved",
    availability: true,
  };

  if (unavailableIds.length > 0) {
    const objectIds = unavailableIds
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));
    if (objectIds.length > 0) {
      base._id = { $nin: objectIds };
    }
  }

  if (filters.maxDailyRate !== null) {
    base.pricePerDay = { $lte: filters.maxDailyRate };
  }

  return base;
}

function scoreEquipmentDoc(doc: EquipmentDocument, filters: RecommendedFilters): number {
  let score = 0;
  const specText = doc.specifications
    ? Object.values(doc.specifications).join(" ").toLowerCase()
    : "";
  const titleText = (doc.title || doc.equipmentName || "").toLowerCase();
  const descriptionText = (doc.description || "").toLowerCase();
  const categoryText = (doc.category || "").toLowerCase();
  const brandModelText = `${doc.brand || ""} ${doc.model || ""}`.toLowerCase();
  const haystack = `${titleText} ${descriptionText} ${categoryText} ${brandModelText} ${specText}`;

  for (const cat of filters.categories) {
    if (categoryText === cat.toLowerCase()) {
      score += 4;
    }
  }

  if (filters.powerType) {
    const powerLower = filters.powerType.toLowerCase();
    if (specText.includes(powerLower)) {
      score += 4;
    } else if (haystack.includes(powerLower)) {
      score += 2;
    }
  }

  for (const kw of filters.keywords) {
    const kwLower = kw.toLowerCase();
    if (titleText.includes(kwLower)) {
      score += 3;
    } else if (categoryText.includes(kwLower) || brandModelText.includes(kwLower)) {
      score += 2;
    } else if (descriptionText.includes(kwLower) || specText.includes(kwLower)) {
      score += 1;
    }
  }

  return score;
}

function serializeEquipment(doc: EquipmentDocument): Equipment {
  const category = EQUIPMENT_CATEGORIES.includes(
    doc.category as (typeof EQUIPMENT_CATEGORIES)[number]
  )
    ? (doc.category as Equipment["category"])
    : "Construction Equipment";

  const rentalType: Equipment["rentalType"] =
    doc.rentalType === "Weekly" || doc.rentalType === "Monthly" ? doc.rentalType : "Daily";

  const condition: Equipment["condition"] =
    doc.condition === "Brand New" || doc.condition === "Good" ? doc.condition : "Excellent";

  const price = Number(doc.pricePerDay ?? doc.rentalPrice ?? 0);

  return {
    _id: doc._id.toString(),
    title: doc.title || doc.equipmentName || "Commercial Machinery",
    equipmentName: doc.equipmentName || doc.title || "Commercial Machinery",
    category,
    rentalType,
    rentalPrice: Number(doc.rentalPrice ?? price),
    pricePerDay: price,
    availableQuantity: Number(doc.availableQuantity ?? 1),
    securityDeposit: Number(doc.securityDeposit ?? 0),
    condition,
    brand: doc.brand ?? "",
    model: doc.model ?? "",
    rentalTerms: doc.rentalTerms ?? "",
    description: doc.description ?? "",
    images: Array.isArray(doc.images) ? doc.images : [],
    specifications:
      doc.specifications && typeof doc.specifications === "object" ? doc.specifications : {},
    location: {
      city: doc.location?.city ?? "Austin",
      state: doc.location?.state ?? "TX",
      address: doc.location?.address,
    },
    availability: Boolean(doc.availability),
    ownerId: doc.ownerId ?? "",
    ownerName: doc.ownerName ?? "Equipment Owner",
    ownerEmail: doc.ownerEmail ?? "",
    status: doc.status ?? "Approved",
    isFeatured: Boolean(doc.isFeatured),
    rating: Number(doc.rating ?? 5.0),
    totalReviews: Number(doc.totalReviews ?? 0),
    totalBookings: Number(doc.totalBookings ?? 0),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * Queries MongoDB with the extracted recommendation filters while strictly
 * enforcing Approved status, availability flag, maxDailyRate, and excluding
 * equipment IDs with overlapping Confirmed/Active bookings.
 */
export async function findRecommendedEquipment(
  filters: RecommendedFilters,
  unavailableIds: string[]
): Promise<Equipment[]> {
  const collection: Collection<EquipmentDocument> = getMongoClient()
    .db(getDbName())
    .collection<EquipmentDocument>("equipment");

  const baseFilter = buildBaseFilter(filters, unavailableIds);
  const categoryFilter: Filter<EquipmentDocument> | null =
    filters.categories.length > 0
      ? {
          category: {
            $in: filters.categories.map((cat) => new RegExp(`^${escapeRegex(cat)}$`, "i")),
          },
        }
      : null;
  const powerFilter = filters.powerType ? buildPowerTypeCondition(filters.powerType) : null;
  const keywordConditions = buildKeywordConditions(filters.keywords);

  const queryAttempts: Filter<EquipmentDocument>[] = [];

  // Pass 1: Strict match (categories + powerType + any keyword)
  const strictAnd: Filter<EquipmentDocument>[] = [];
  if (categoryFilter) strictAnd.push(categoryFilter);
  if (powerFilter) strictAnd.push(powerFilter);
  if (keywordConditions.length > 0) strictAnd.push({ $or: keywordConditions });
  queryAttempts.push(strictAnd.length > 0 ? { $and: [baseFilter, ...strictAnd] } : baseFilter);

  // Pass 2: Drop powerType requirement while keeping category + keyword
  if (powerFilter && (categoryFilter || keywordConditions.length > 0)) {
    const relaxedAnd: Filter<EquipmentDocument>[] = [];
    if (categoryFilter) relaxedAnd.push(categoryFilter);
    if (keywordConditions.length > 0) relaxedAnd.push({ $or: keywordConditions });
    queryAttempts.push({ $and: [baseFilter, ...relaxedAnd] });
  }

  // Pass 3: Match either category or keywords (still keeps status, availability, dates, and maxDailyRate)
  const broadOr: Filter<EquipmentDocument>[] = [];
  if (categoryFilter) broadOr.push(categoryFilter);
  if (keywordConditions.length > 0) broadOr.push(...keywordConditions);
  if (powerFilter) broadOr.push(powerFilter);
  if (broadOr.length > 0) {
    queryAttempts.push({ $and: [baseFilter, { $or: broadOr }] });
  }

  let matchedDocs: EquipmentDocument[] = [];
  for (const query of queryAttempts) {
    const docs = await collection
      .find(query)
      .sort({ rating: -1, totalBookings: -1, createdAt: -1 })
      .limit(CANDIDATE_SCAN_LIMIT)
      .toArray();
    if (docs.length > 0) {
      matchedDocs = docs;
      break;
    }
  }

  // Rank candidates by how well they match extracted filters, then rating & popularity
  const ranked = matchedDocs
    .map((doc) => ({ doc, score: scoreEquipmentDoc(doc, filters) }))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ratingDiff = Number(b.doc.rating ?? 0) - Number(a.doc.rating ?? 0);
      if (ratingDiff !== 0) return ratingDiff;
      return Number(b.doc.totalBookings ?? 0) - Number(a.doc.totalBookings ?? 0);
    })
    .slice(0, MAX_RESULTS)
    .map(({ doc }) => serializeEquipment(doc));

  return ranked;
}
