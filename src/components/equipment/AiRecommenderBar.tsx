"use client";

import * as React from "react";
import {
  AlertCircle,
  Calendar,
  DollarSign,
  RotateCcw,
  Sparkles,
  Tag,
  X,
  Zap,
} from "lucide-react";
import { EquipmentCard } from "@/components/equipment/EquipmentCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { recommendRequestSchema } from "@/lib/schemas";
import { formatCurrency } from "@/lib/utils";
import type { EquipmentRecommendResponse } from "@/types";

const EXAMPLE_PROMPTS: readonly string[] = [
  "2-day concrete driveway repair in a tight backyard",
  "Quiet electric scissor lift under $200/day for indoor warehouse",
  "Outdoor wedding PA sound system and camera kit",
  "Diesel excavator for deep utility trenching",
];

interface ApiErrorPayload {
  message?: string;
}

interface AiRecommenderBarProps {
  onApplyFilters?: (filters: {
    category?: string;
    maxPrice?: string;
    search?: string;
  }) => void;
}

export function AiRecommenderBar({ onApplyFilters }: AiRecommenderBarProps) {
  const [query, setQuery] = React.useState("");
  const [startDate, setStartDate] = React.useState("");
  const [endDate, setEndDate] = React.useState("");
  const [showDates, setShowDates] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<EquipmentRecommendResponse | null>(null);

  const runRecommendation = React.useCallback(
    async (overrideQuery?: string) => {
      const targetQuery = (overrideQuery ?? query).trim();
      const payload = {
        query: targetQuery,
        ...(startDate ? { startDate } : {}),
        ...(endDate ? { endDate } : {}),
      };

      const validation = recommendRequestSchema.safeParse(payload);
      if (!validation.success) {
        setError(validation.error.issues[0]?.message ?? "Please enter a valid description.");
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const response = await fetch("/api/equipment/recommend", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(validation.data),
        });

        const data = (await response.json().catch(() => ({}))) as
          | EquipmentRecommendResponse
          | ApiErrorPayload;

        if (!response.ok) {
          const message =
            "message" in data && typeof data.message === "string"
              ? data.message
              : "Could not get recommendations right now. Please try again.";
          setError(message);
          setResult(null);
          return;
        }

        setResult(data as EquipmentRecommendResponse);
      } catch {
        setError("Network error while requesting AI recommendations.");
        setResult(null);
      } finally {
        setLoading(false);
      }
    },
    [query, startDate, endDate]
  );

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void runRecommendation();
  };

  const handleChipClick = (prompt: string) => {
    setQuery(prompt);
    void runRecommendation(prompt);
  };

  const handleClear = () => {
    setQuery("");
    setStartDate("");
    setEndDate("");
    setResult(null);
    setError(null);
  };

  const handleApplyToCatalog = () => {
    if (!result || !onApplyFilters) return;
    const { categories, maxDailyRate, keywords } = result.extractedFilters;
    onApplyFilters({
      category: categories[0],
      maxPrice: maxDailyRate !== null ? String(maxDailyRate) : undefined,
      search: keywords[0],
    });
  };

  const hasExtractedBadges =
    result !== null &&
    (result.extractedFilters.categories.length > 0 ||
      result.extractedFilters.maxDailyRate !== null ||
      result.extractedFilters.powerType !== null ||
      result.extractedFilters.keywords.length > 0 ||
      Boolean(result.dateRange));

  return (
    <section
      aria-label="AI Equipment Recommender"
      className="rounded-2xl border border-amber-surface-border bg-card shadow-xs overflow-hidden mb-8"
    >
      {/* Top Input Surface */}
      <div className="p-4 sm:p-6 bg-amber-surface/50 dark:bg-amber-surface/30 border-b border-border/60">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className="h-8 w-8 rounded-lg bg-amber text-graphite flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-foreground leading-tight">
                AI Equipment Recommender
              </h2>
              <p className="text-xs text-muted-foreground">
                Describe your job in plain English to find available matching machinery.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowDates((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-text hover:underline self-start sm:self-auto"
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>{showDates ? "Hide rental dates" : "Check dates (optional)"}</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Sparkles className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-amber-text pointer-events-none" />
              <Input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="e.g., 2-day concrete driveway repair in a tight backyard under $350/day"
                className="pl-9 h-10 bg-background text-sm"
                aria-label="Describe the job or equipment you need"
                maxLength={500}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                disabled={loading}
                className="h-10 px-5 bg-amber text-graphite hover:bg-amber/90 font-bold text-xs gap-1.5 flex-1 sm:flex-none"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{loading ? "Matching..." : "Recommend"}</span>
              </Button>

              {(result || query || error) && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleClear}
                  className="h-10 px-3 text-xs"
                  aria-label="Clear recommendations"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {showDates && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 max-w-md">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Start Date
                </span>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-9 text-xs bg-background"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  End Date
                </span>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  min={startDate || undefined}
                  className="h-9 text-xs bg-background"
                />
              </label>
            </div>
          )}
        </form>

        {/* Example Prompt Chips */}
        <div className="mt-3 flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-semibold text-muted-foreground mr-1">
            Try:
          </span>
          {EXAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => handleChipClick(prompt)}
              className="text-[11px] font-medium px-2.5 py-1 rounded-full border border-border bg-background text-foreground hover:border-amber hover:bg-amber/10 hover:text-amber-text transition-colors disabled:opacity-50"
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {/* Loading Skeleton State */}
      {loading && (
        <div className="p-4 sm:p-6 space-y-5">
          <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2.5">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-3.5 w-full max-w-2xl" />
            <div className="flex gap-2 pt-1">
              <Skeleton className="h-5 w-28 rounded-full" />
              <Skeleton className="h-5 w-24 rounded-full" />
              <Skeleton className="h-5 w-20 rounded-full" />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="rounded-xl border border-border p-4 space-y-3 bg-background"
              >
                <Skeleton className="aspect-[16/10] w-full rounded-lg" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-8 w-full mt-2" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Error Banner */}
      {!loading && error && (
        <div className="p-4 sm:p-6">
          <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs sm:text-sm text-foreground">{error}</p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void runRecommendation()}
              className="text-xs shrink-0 gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* AI Reasoning Banner + Matching Equipment Grid */}
      {!loading && !error && result && (
        <div className="p-4 sm:p-6 space-y-5">
          {/* Concise AI Reasoning Banner */}
          <div className="rounded-xl border border-amber-surface-border bg-amber-surface/40 dark:bg-amber-surface/20 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-text flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5" />
                    {result.fallbackUsed ? "Smart Keyword Match" : "AI Recommendation"}
                  </span>
                  <Badge variant="outline" className="text-[11px] bg-background">
                    {result.results.length}{" "}
                    {result.results.length === 1 ? "match" : "matches"} available
                  </Badge>
                </div>
                <p className="text-sm text-foreground leading-relaxed">
                  {result.reasoning}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onApplyFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleApplyToCatalog}
                    className="text-xs h-8"
                  >
                    Apply to catalog
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClear}
                  className="text-xs h-8 text-muted-foreground hover:text-foreground"
                >
                  Clear
                </Button>
              </div>
            </div>

            {hasExtractedBadges && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {result.extractedFilters.categories.map((cat) => (
                  <Badge key={`cat-${cat}`} variant="amber" className="text-[11px] gap-1">
                    <Tag className="h-3 w-3" />
                    {cat}
                  </Badge>
                ))}
                {result.extractedFilters.maxDailyRate !== null && (
                  <Badge variant="secondary" className="text-[11px] gap-1">
                    <DollarSign className="h-3 w-3" />
                    Max {formatCurrency(result.extractedFilters.maxDailyRate)}/day
                  </Badge>
                )}
                {result.extractedFilters.powerType && (
                  <Badge variant="info" className="text-[11px] gap-1">
                    <Zap className="h-3 w-3" />
                    {result.extractedFilters.powerType}
                  </Badge>
                )}
                {result.dateRange && (
                  <Badge variant="success" className="text-[11px] gap-1">
                    <Calendar className="h-3 w-3" />
                    {result.dateRange.startDate} to {result.dateRange.endDate}
                  </Badge>
                )}
                {result.extractedFilters.keywords.map((kw) => (
                  <Badge key={`kw-${kw}`} variant="outline" className="text-[11px] bg-background">
                    {kw}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {/* Matching Equipment Cards */}
          {result.results.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center bg-background">
              <p className="text-sm font-semibold text-foreground">
                No available equipment matched all extracted criteria
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Try broadening your budget, changing your rental dates, or removing specific constraints.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {result.results.map((item) => (
                <EquipmentCard
                  key={item._id}
                  item={item}
                  requireAuthForDetails={true}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
