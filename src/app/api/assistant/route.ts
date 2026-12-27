import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  buildFallbackRecommendation,
  findRecommendedEquipment,
} from "@/lib/recommender";
import {
  buildFallbackScopeEstimate,
  computeServerQuote,
} from "@/lib/quote-estimator";
import type { Equipment } from "@/types";

const DEFAULT_LLM_API_URL = "https://api.openai.com/v1/chat/completions";
const DEFAULT_LLM_MODEL = "gpt-4o-mini";
const DEFAULT_TIMEOUT_MS = 8000;

const assistantRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Please enter a message")
    .max(600, "Message must be 600 characters or fewer"),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(1000),
      })
    )
    .max(12)
    .optional(),
});

interface AssistantLink {
  label: string;
  href: string;
}

interface AssistantResponsePayload {
  reply: string;
  suggestedEquipment: Array<{
    _id: string;
    title: string;
    category: string;
    pricePerDay: number;
    rating: number;
    imageUrl: string;
    location: string;
  }>;
  quickReplies: string[];
  links: AssistantLink[];
  mode: "ai" | "smart";
}

function formatEquipmentCards(items: Equipment[]) {
  return items.slice(0, 3).map((item) => ({
    _id: item._id,
    title: item.title,
    category: item.category,
    pricePerDay: item.pricePerDay,
    rating: item.rating,
    imageUrl: item.images?.[0] ?? "",
    location: `${item.location?.city ?? "Austin"}, ${item.location?.state ?? "TX"}`,
  }));
}

function matchFaqReply(message: string): {
  reply: string;
  quickReplies: string[];
  links: AssistantLink[];
} | null {
  const lower = message.toLowerCase();

  if (/\b(deposit|hold|refund|security|stripe|charge|pre-auth|capture)\b/.test(lower)) {
    return {
      reply:
        "EquipLoop places a temporary security deposit authorization hold via Stripe when you book — your card is not charged the deposit unless damage or late return requires capture. Once the owner confirms a clean return, the hold is automatically released.",
      quickReplies: [
        "How are rental fees calculated?",
        "How do I cancel a booking?",
        "Browse available equipment",
      ],
      links: [
        { label: "How It Works", href: "/how-it-works" },
        { label: "Browse Equipment", href: "/equipment" },
      ],
    };
  }

  if (/\b(deliver|pickup|shipping|drop-off|drop off|km|mile|transport)\b/.test(lower)) {
    return {
      reply:
        "You can choose Pickup ($0) or Job-Site Delivery during booking. Delivery is estimated at a $45 base fee plus $2.50/km from the depot. Enter your distance in the AI Quote Estimator drawer on the Equipment page for an exact estimate.",
      quickReplies: [
        "Estimate a 3-day concrete job",
        "How do security deposits work?",
        "Show generators for backup power",
      ],
      links: [
        { label: "Browse Equipment", href: "/equipment" },
        { label: "Contact Support", href: "/contact" },
      ],
    };
  }

  if (/\b(late|overdue|extend|return|cancel|refund policy)\b/.test(lower)) {
    return {
      reply:
        "If a rental runs past its return date, EquipLoop's hourly lifecycle job marks it overdue and calculates prorated late fees based on the daily rate. To extend or resolve a booking issue, open your Dashboard or contact the equipment owner.",
      quickReplies: [
        "How do security deposits work?",
        "Where is my dashboard?",
        "Recommend heavy machinery",
      ],
      links: [
        { label: "Go to Dashboard", href: "/dashboard" },
        { label: "Terms & Conditions", href: "/terms" },
      ],
    };
  }

  if (/\b(owner|list|rent out|fleet|maintenance|blackout|become)\b/.test(lower)) {
    return {
      reply:
        "Fleet owners can list equipment from the Dashboard, set daily rates and security deposits, schedule maintenance blackout windows (which automatically block overlapping bookings), and track revenue analytics.",
      quickReplies: [
        "How do security deposits work?",
        "How does delivery pricing work?",
        "Browse available equipment",
      ],
      links: [
        { label: "Open Dashboard", href: "/dashboard" },
        { label: "Register Account", href: "/register" },
      ],
    };
  }

  if (/\b(login|sign in|signup|sign up|register|account|dashboard)\b/.test(lower)) {
    return {
      reply:
        "Sign in or create a free EquipLoop account to book machinery, track active rentals, manage security deposits, leave reviews, or list your own fleet equipment.",
      quickReplies: [
        "How do security deposits work?",
        "Recommend a scissor lift",
        "How does delivery pricing work?",
      ],
      links: [
        { label: "Sign In", href: "/login" },
        { label: "Create Account", href: "/register" },
        { label: "Dashboard", href: "/dashboard" },
      ],
    };
  }

  if (/^(hi|hello|hey|help|yo|hola|greetings)\b/.test(lower.trim())) {
    return {
      reply:
        "Hi! I'm the EquipLoop Live Assistant. Tell me about the job you're planning, a budget (like \"under $250/day\"), or ask about delivery, deposits, bookings, and listing your equipment.",
      quickReplies: [
        "Concrete driveway repair",
        "Electric scissor lift under $200/day",
        "How do security deposits work?",
        "Estimate a 3-day rental",
      ],
      links: [
        { label: "Browse Equipment", href: "/equipment" },
        { label: "Categories", href: "/categories" },
      ],
    };
  }

  return null;
}

async function tryOptionalLlmReply(
  message: string,
  history: Array<{ role: "user" | "assistant"; content: string }>,
  contextSummary: string
): Promise<string | null> {
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (!apiKey) return null;

  const endpoint = (process.env.LLM_API_URL?.trim() || DEFAULT_LLM_API_URL).replace(
    /\/+$/,
    ""
  );
  const model = process.env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        max_tokens: 240,
        messages: [
          {
            role: "system",
            content: [
              "You are the EquipLoop Live Assistant for a commercial equipment rental marketplace.",
              "Keep answers concise (2-4 sentences), helpful, and grounded in the catalog context below.",
              "Never invent fake prices or URLs. Mention security deposits are Stripe authorization holds.",
              contextSummary ? `Live catalog context:\n${contextSummary}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          },
          ...history.slice(-6),
          { role: "user", content: message },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) return null;
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    return content && content.length > 0 ? content : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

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

  const parsed = assistantRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        success: false,
        message: parsed.error.issues[0]?.message ?? "Invalid message",
      },
      { status: 400 }
    );
  }

  const { message, history = [] } = parsed.data;
  const lower = message.toLowerCase();

  // Check quick FAQ intents first (instant, zero external dependency)
  const faq = matchFaqReply(message);
  if (faq && !/\b(recommend|find|show|need|rent|estimate|quote|price for)\b/.test(lower)) {
    const response: AssistantResponsePayload = {
      reply: faq.reply,
      suggestedEquipment: [],
      quickReplies: faq.quickReplies,
      links: faq.links,
      mode: "smart",
    };
    return NextResponse.json(response, { status: 200 });
  }

  const wantsEstimate = /\b(estimate|quote|cost|total|budget for|\d+\s*-?\s*day)\b/.test(
    lower
  );
  const daysMatch = lower.match(/(\d{1,2})\s*-?\s*day/);
  const durationDays = daysMatch ? Math.min(90, Math.max(1, Number(daysMatch[1]))) : 2;
  const kmMatch = lower.match(/(\d{1,3})\s*km/);
  const locationKm = kmMatch ? Number(kmMatch[1]) : undefined;

  let matchedEquipment: Equipment[] = [];
  let smartReply = "";
  let contextSummary = "";
  const links: AssistantLink[] = [{ label: "Browse All Equipment", href: "/equipment" }];
  const quickReplies: string[] = [
    "How do security deposits work?",
    "How does delivery pricing work?",
    "Show electric lifts under $200/day",
  ];

  // Try live catalog recommendation / quote computation using existing helpers
  try {
    if (wantsEstimate && message.length >= 5) {
      const scope = buildFallbackScopeEstimate({
        projectBrief: message,
        durationDays,
        locationKm,
      });
      const quote = await computeServerQuote({
        scope,
        durationDays,
        locationKm,
        fallbackUsed: true,
      });

      const lineSummary =
        quote.lineItems.length > 0
          ? quote.lineItems
              .map(
                (li) =>
                  `${li.title} ($${li.dailyRate}/day × ${li.durationDays}d = $${li.lineTotal})`
              )
              .join(", ")
          : "No matching available items found";

      smartReply = `For a ${durationDays}-day scope${
        locationKm ? ` with ${locationKm} km delivery` : ""
      }, I estimate ~${quote.estimatedOperatingHours} operating hours. Matching options: ${lineSummary}. Estimated total: $${quote.estimatedTotal}${
        quote.estimatedDeliveryFee > 0
          ? ` (includes $${quote.estimatedDeliveryFee} delivery)`
          : ""
      }.`;
      contextSummary = smartReply;

      matchedEquipment = quote.lineItems.map((li) => ({
        _id: li.equipmentId,
        title: li.title,
        equipmentName: li.title,
        category: li.category,
        rentalType: "Daily",
        rentalPrice: li.dailyRate,
        pricePerDay: li.dailyRate,
        availableQuantity: 1,
        securityDeposit: 0,
        condition: "Excellent",
        brand: "",
        model: "",
        rentalTerms: "",
        description: "",
        images: li.imageUrl ? [li.imageUrl] : [],
        specifications: {},
        location: { city: "Available", state: "US" },
        availability: true,
        ownerId: "",
        ownerName: "",
        ownerEmail: "",
        status: "Approved",
        isFeatured: false,
        rating: 5,
        totalReviews: 0,
        totalBookings: 0,
      }));
    } else {
      const extracted = buildFallbackRecommendation(message);
      matchedEquipment = await findRecommendedEquipment(
        {
          categories: extracted.categories,
          maxDailyRate: extracted.maxDailyRate,
          powerType: extracted.powerType,
          keywords: extracted.keywords,
        },
        []
      );

      if (matchedEquipment.length > 0) {
        const preview = matchedEquipment
          .slice(0, 3)
          .map((item) => `${item.title} ($${item.pricePerDay}/day)`)
          .join(", ");
        smartReply = `${extracted.reasoning} Top available matches: ${preview}. Click any item below to view specs and book.`;
        contextSummary = `Matched equipment:\n${matchedEquipment
          .slice(0, 5)
          .map(
            (e) =>
              `- ${e.title} (${e.category}, $${e.pricePerDay}/day, ${e.location.city}, ${e.location.state})`
          )
          .join("\n")}`;
      } else {
        smartReply =
          "I couldn't find an exact match in the live catalog for that phrasing. Try describing the task (like \"concrete repair\", \"generator\", \"scissor lift\", or \"camera kit\") or browse our full equipment directory.";
      }
    }
  } catch (err) {
    console.warn(
      "[POST /api/assistant] Catalog lookup unavailable:",
      err instanceof Error ? err.message : "Unknown error"
    );
    smartReply =
      faq?.reply ??
      "I can help you find commercial equipment, estimate rental costs, or answer questions about bookings, delivery, and security deposits. Try asking about a specific job or browse the catalog directly.";
  }

  // Upgrade reply with existing optional LLM env vars ONLY if already configured
  const llmReply = await tryOptionalLlmReply(message, history, contextSummary);

  const response: AssistantResponsePayload = {
    reply: llmReply ?? smartReply,
    suggestedEquipment: formatEquipmentCards(matchedEquipment),
    quickReplies,
    links,
    mode: llmReply ? "ai" : "smart",
  };

  return NextResponse.json(response, { status: 200 });
}
