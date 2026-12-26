"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  Calculator,
  Clock,
  Filter,
  RotateCcw,
  Sparkles,
  Truck,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { EquipmentImage } from "@/components/equipment/EquipmentImage";
import { useSession } from "@/lib/auth-client";
import { quoteEstimateRequestSchema } from "@/lib/schemas";
import { formatCurrency } from "@/lib/utils";
import { toast } from "sonner";
import type { QuoteEstimateResponse, QuoteLineItem } from "@/types";

interface ApiErrorPayload {
  message?: string;
}

interface JobScopeEstimatorDrawerProps {
  onApplySuggestedFilters?: (category: string) => void;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline" | "secondary";
  triggerClassName?: string;
  defaultProjectBrief?: string;
}

function buildBookingDraftUrl(
  item: QuoteLineItem,
  durationDays: number,
  locationKm: number | null,
  scopeSummary: string
): string {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const end = new Date(start);
  end.setDate(start.getDate() + Math.max(0, durationDays - 1));

  const params = new URLSearchParams({
    startDate: start.toISOString().split("T")[0],
    endDate: end.toISOString().split("T")[0],
    deliveryOption: locationKm !== null && locationKm > 0 ? "Delivery" : "Pickup",
    notes: scopeSummary.slice(0, 220),
  });

  return `/equipment/${item.equipmentId}?${params.toString()}`;
}

export function JobScopeEstimatorDrawer({
  onApplySuggestedFilters,
  triggerLabel = "AI Quote Estimator",
  triggerVariant = "outline",
  triggerClassName,
  defaultProjectBrief = "",
}: JobScopeEstimatorDrawerProps) {
  const router = useRouter();
  const { data: session } = useSession();

  const [open, setOpen] = React.useState(false);
  const [projectBrief, setProjectBrief] = React.useState(defaultProjectBrief);
  const [durationDays, setDurationDays] = React.useState("2");
  const [locationKm, setLocationKm] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [quote, setQuote] = React.useState<QuoteEstimateResponse | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen && defaultProjectBrief && !projectBrief) {
      setProjectBrief(defaultProjectBrief);
    }
  };

  const handleEstimate = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const rawPayload = {
      projectBrief: projectBrief.trim(),
      ...(durationDays.trim() ? { durationDays: Number(durationDays) } : {}),
      ...(locationKm.trim() ? { locationKm: Number(locationKm) } : {}),
    };

    const parsed = quoteEstimateRequestSchema.safeParse(rawPayload);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check your project details.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/quotes/estimate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });

      const data = (await response.json().catch(() => ({}))) as
        | QuoteEstimateResponse
        | ApiErrorPayload;

      if (!response.ok) {
        const message =
          "message" in data && typeof data.message === "string"
            ? data.message
            : "Could not estimate this project right now.";
        setError(message);
        setQuote(null);
        return;
      }

      setQuote(data as QuoteEstimateResponse);
    } catch {
      setError("Network error while calculating your quote estimate.");
      setQuote(null);
    } finally {
      setLoading(false);
    }
  };

  const handleApplyFilters = () => {
    const primaryCategory =
      quote?.recommendedCategories?.[0] ?? quote?.lineItems[0]?.category;
    if (!primaryCategory) return;

    setOpen(false);
    if (onApplySuggestedFilters) {
      onApplySuggestedFilters(primaryCategory);
      toast.success(`Filtered catalog to ${primaryCategory}`);
    } else {
      router.push(`/equipment?category=${encodeURIComponent(primaryCategory)}`);
    }
  };

  const handlePrefillDraft = (item: QuoteLineItem) => {
    if (!quote) return;
    const targetUrl = buildBookingDraftUrl(
      item,
      quote.durationDays ?? item.durationDays,
      quote.locationKm ?? null,
      quote.scopeSummary
    );
    setOpen(false);
    if (!session?.user) {
      toast.info("Please sign in to continue with your prefilled booking draft");
      router.push(`/login?redirect=${encodeURIComponent(targetUrl)}`);
      return;
    }
    router.push(targetUrl);
  };

  const handleReset = () => {
    setProjectBrief(defaultProjectBrief);
    setDurationDays("2");
    setLocationKm("");
    setQuote(null);
    setError(null);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant={triggerVariant}
          size="sm"
          className={
            triggerClassName ??
            "gap-1.5 text-xs font-semibold border-amber-surface-border bg-amber-surface/60 text-amber-text hover:bg-amber-surface hover:text-amber-text"
          }
        >
          <Calculator className="h-3.5 w-3.5" />
          <span>{triggerLabel}</span>
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="w-full sm:max-w-lg p-0 flex flex-col overflow-hidden"
      >
        <SheetHeader className="p-6 pb-4 border-b border-border bg-card text-left">
          <div className="flex items-center gap-2">
            <span className="h-8 w-8 rounded-lg bg-amber text-graphite flex items-center justify-center shrink-0">
              <Calculator className="h-4 w-4" />
            </span>
            <div>
              <SheetTitle className="text-base font-bold text-foreground">
                AI Quote &amp; Job-Scope Estimator
              </SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                Get an itemized rental estimate calculated from live EquipLoop rates.
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <form onSubmit={handleEstimate} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="quote-project-brief"
                className="text-xs font-bold uppercase tracking-wider text-muted-foreground block"
              >
                Project Brief
              </label>
              <Textarea
                id="quote-project-brief"
                value={projectBrief}
                onChange={(e) => setProjectBrief(e.target.value)}
                placeholder="e.g., Remove and repour a 400 sq ft concrete driveway section, dig a 30 ft drainage trench, and haul away debris."
                rows={4}
                maxLength={1000}
                className="text-sm resize-none bg-background"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="quote-duration-days"
                  className="text-xs font-bold uppercase tracking-wider text-muted-foreground block"
                >
                  Duration (Days)
                </label>
                <Input
                  id="quote-duration-days"
                  type="number"
                  min={1}
                  max={90}
                  step={1}
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="h-9 text-sm bg-background"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="quote-location-km"
                  className="text-xs font-bold uppercase tracking-wider text-muted-foreground block"
                >
                  Delivery Distance (km, optional)
                </label>
                <Input
                  id="quote-location-km"
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  placeholder="0 for depot pickup"
                  value={locationKm}
                  onChange={(e) => setLocationKm(e.target.value)}
                  className="h-9 text-sm bg-background"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <Button
                type="submit"
                disabled={loading}
                className="flex-1 bg-amber text-graphite hover:bg-amber/90 font-bold text-xs gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{loading ? "Calculating Quote..." : "Generate Estimate"}</span>
              </Button>
              {(quote || error) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  className="h-9 text-xs gap-1"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </Button>
              )}
            </div>
          </form>

          {/* Loading Skeleton */}
          {loading && (
            <div className="space-y-4 pt-2">
              <div className="rounded-xl border border-border p-4 space-y-2.5">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-5/6" />
              </div>
              <div className="space-y-2.5">
                <Skeleton className="h-16 w-full rounded-xl" />
                <Skeleton className="h-16 w-full rounded-xl" />
              </div>
              <div className="rounded-xl border border-border p-4 space-y-2">
                <Skeleton className="h-3.5 w-1/2" />
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="h-6 w-1/3 ml-auto" />
              </div>
            </div>
          )}

          {/* Error State */}
          {!loading && error && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-foreground leading-relaxed">{error}</p>
            </div>
          )}

          {/* Quote Result */}
          {!loading && !error && quote && (
            <div className="space-y-5 pt-2">
              {/* Scope Summary */}
              <div className="rounded-xl border border-amber-surface-border bg-amber-surface/40 dark:bg-amber-surface/20 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-text flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5" />
                    {quote.fallbackUsed ? "Rule-Based Scope Estimate" : "AI Scope Summary"}
                  </span>
                  <Badge variant="outline" className="text-[11px] bg-background gap-1">
                    <Clock className="h-3 w-3" />
                    ~{quote.estimatedOperatingHours} op hrs
                  </Badge>
                </div>

                <p className="text-xs sm:text-sm text-foreground leading-relaxed">
                  {quote.scopeSummary}
                </p>

                <div className="flex items-start gap-2 text-xs text-muted-foreground pt-1 border-t border-border/60">
                  <Truck className="h-3.5 w-3.5 text-amber-text shrink-0 mt-0.5" />
                  <span>{quote.deliveryWindowNote}</span>
                </div>
              </div>

              {/* Suggested Attachments */}
              {quote.suggestedAttachments.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <Wrench className="h-3.5 w-3.5" />
                    <span>Suggested Attachments</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {quote.suggestedAttachments.map((attachment) => (
                      <Badge key={attachment} variant="secondary" className="text-[11px]">
                        {attachment}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Itemized Breakdown */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Itemized Rental Breakdown
                </div>

                {quote.lineItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                    No matching equipment rates were found in the catalog.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {quote.lineItems.map((item) => (
                      <div
                        key={item.equipmentId}
                        className="rounded-xl border border-border bg-card p-3 flex items-center gap-3"
                      >
                        <div className="relative h-14 w-20 rounded-lg overflow-hidden bg-muted shrink-0">
                          <EquipmentImage
                            src={
                              item.imageUrl ||
                              "https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=800&q=80"
                            }
                            alt={item.title}
                            className="h-full w-full object-cover"
                            sizes="80px"
                            fill
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-foreground truncate">
                            {item.title}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {formatCurrency(item.dailyRate)}/day &times; {item.durationDays}{" "}
                            {item.durationDays === 1 ? "day" : "days"}
                          </div>
                          <button
                            type="button"
                            onClick={() => handlePrefillDraft(item)}
                            className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-text hover:underline"
                          >
                            <span>Prefill booking draft</span>
                            <ArrowUpRight className="h-3 w-3" />
                          </button>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-extrabold text-foreground">
                            {formatCurrency(item.lineTotal)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Server-Computed Totals */}
              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Equipment Subtotal</span>
                  <span className="font-semibold text-foreground">
                    {formatCurrency(quote.subtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>
                    Estimated Delivery Fee
                    {typeof quote.locationKm === "number" && quote.locationKm > 0
                      ? ` (${quote.locationKm} km)`
                      : " (Depot Pickup)"}
                  </span>
                  <span className="font-semibold text-foreground">
                    {formatCurrency(quote.estimatedDeliveryFee)}
                  </span>
                </div>
                <div className="pt-2 border-t border-border flex items-center justify-between text-sm font-extrabold text-foreground">
                  <span>Estimated Total</span>
                  <span className="text-amber-text">{formatCurrency(quote.estimatedTotal)}</span>
                </div>
                <p className="text-[10px] text-muted-foreground pt-1">
                  Totals are calculated server-side from live catalog rates. Security deposits and marketplace fees are finalized at checkout.
                </p>
              </div>

              {/* Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleApplyFilters}
                  className="text-xs font-semibold gap-1.5"
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>Apply Suggested Filters</span>
                </Button>

                {quote.lineItems[0] && (
                  <Button
                    type="button"
                    onClick={() => handlePrefillDraft(quote.lineItems[0])}
                    className="bg-amber text-graphite hover:bg-amber/90 text-xs font-bold gap-1.5"
                  >
                    <span>Prefill Top Match</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
