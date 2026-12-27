"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bot,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, formatCurrency } from "@/lib/utils";

interface SuggestedEquipmentItem {
  _id: string;
  title: string;
  category: string;
  pricePerDay: number;
  rating: number;
  imageUrl: string;
  location: string;
}

interface AssistantLink {
  label: string;
  href: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  suggestedEquipment?: SuggestedEquipmentItem[];
  quickReplies?: string[];
  links?: AssistantLink[];
  mode?: "ai" | "smart";
}

const INITIAL_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  content:
    "Hi! I'm the EquipLoop Live Assistant. Ask me to recommend equipment for a job, estimate a rental cost, or explain deposits, delivery, and bookings.",
  quickReplies: [
    "Concrete driveway repair",
    "Electric scissor lift under $200/day",
    "How do security deposits work?",
    "Estimate a 3-day generator rental",
  ],
  mode: "smart",
};

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function LiveAssistantWidget() {
  const [open, setOpen] = React.useState(false);
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [messages, setMessages] = React.useState<ChatMessage[]>([INITIAL_MESSAGE]);

  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      scrollRef.current?.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: "smooth",
      });
      inputRef.current?.focus();
    }
  }, [open, messages, sending]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const sendMessage = React.useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text || sending) return;

      const userMsg: ChatMessage = {
        id: makeId(),
        role: "user",
        content: text,
      };

      const nextHistory = [...messages, userMsg]
        .filter((m) => m.id !== "welcome")
        .slice(-10)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setInput("");
      setSending(true);

      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, history: nextHistory }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          reply?: string;
          message?: string;
          suggestedEquipment?: SuggestedEquipmentItem[];
          quickReplies?: string[];
          links?: AssistantLink[];
          mode?: "ai" | "smart";
        };

        if (!res.ok || !data.reply) {
          throw new Error(data.message || "Could not reach assistant right now.");
        }

        const assistantMsg: ChatMessage = {
          id: makeId(),
          role: "assistant",
          content: data.reply,
          suggestedEquipment: data.suggestedEquipment ?? [],
          quickReplies: data.quickReplies ?? [],
          links: data.links ?? [],
          mode: data.mode ?? "smart",
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: makeId(),
            role: "assistant",
            content:
              err instanceof Error
                ? `Sorry, I ran into an issue: ${err.message}`
                : "Sorry, something went wrong. Please try again.",
            quickReplies: ["Browse available equipment", "How do security deposits work?"],
            links: [{ label: "Browse Equipment", href: "/equipment" }],
            mode: "smart",
          },
        ]);
      } finally {
        setSending(false);
      }
    },
    [input, messages, sending]
  );

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleReset = () => {
    setMessages([INITIAL_MESSAGE]);
    setInput("");
  };

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <section
          role="dialog"
          aria-label="EquipLoop Live Assistant"
          className="w-[calc(100vw-2.5rem)] sm:w-[390px] h-[520px] max-h-[calc(100vh-7rem)] rounded-2xl border border-border bg-card text-card-foreground shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-graphite text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-amber text-graphite flex items-center justify-center shrink-0">
                <Sparkles className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold leading-tight truncate">
                  EquipLoop Live Assistant
                </p>
                <p className="text-[11px] text-white/75 flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 inline-block" />
                  Online · Instant catalog help
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleReset}
                title="Reset conversation"
                aria-label="Reset conversation"
                className="h-8 w-8 rounded-lg text-white/80 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                title="Close assistant"
                aria-label="Close assistant"
                className="h-8 w-8 rounded-lg text-white/80 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto px-3.5 py-4 space-y-3.5 bg-background/60"
          >
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex items-start gap-2",
                  msg.role === "user" ? "flex-row-reverse" : "flex-row"
                )}
              >
                <div
                  className={cn(
                    "h-7 w-7 rounded-full flex items-center justify-center shrink-0 mt-0.5",
                    msg.role === "user"
                      ? "bg-amber text-graphite"
                      : "bg-muted text-foreground border border-border"
                  )}
                >
                  {msg.role === "user" ? (
                    <User className="h-3.5 w-3.5" />
                  ) : (
                    <Bot className="h-3.5 w-3.5" />
                  )}
                </div>

                <div
                  className={cn(
                    "max-w-[82%] space-y-2",
                    msg.role === "user" ? "items-end" : "items-start"
                  )}
                >
                  <div
                    className={cn(
                      "rounded-2xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap",
                      msg.role === "user"
                        ? "bg-amber text-graphite font-medium rounded-tr-sm"
                        : "bg-card border border-border text-foreground rounded-tl-sm shadow-xs"
                    )}
                  >
                    {msg.content}
                  </div>

                  {/* Suggested equipment cards */}
                  {msg.suggestedEquipment && msg.suggestedEquipment.length > 0 && (
                    <div className="space-y-1.5 w-full">
                      {msg.suggestedEquipment.map((item) => (
                        <Link
                          key={item._id}
                          href={`/equipment/${item._id}`}
                          onClick={() => setOpen(false)}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-2.5 hover:border-amber transition-colors group"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate group-hover:text-amber-text">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {item.category} · {formatCurrency(item.pricePerDay)}/day
                            </p>
                          </div>
                          <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-amber-text shrink-0" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {/* Navigation links */}
                  {msg.links && msg.links.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {msg.links.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-amber hover:text-amber-text transition-colors"
                        >
                          {link.label}
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {/* Quick replies */}
                  {msg.quickReplies && msg.quickReplies.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {msg.quickReplies.map((qr) => (
                        <button
                          key={qr}
                          type="button"
                          disabled={sending}
                          onClick={() => void sendMessage(qr)}
                          className="rounded-full border border-amber-surface-border bg-amber-surface/50 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-amber hover:text-graphite transition-colors disabled:opacity-50"
                        >
                          {qr}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex items-start gap-2">
                <div className="h-7 w-7 rounded-full bg-muted border border-border flex items-center justify-center shrink-0">
                  <Bot className="h-3.5 w-3.5" />
                </div>
                <div className="rounded-2xl rounded-tl-sm bg-card border border-border px-3.5 py-2.5 flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber animate-bounce [animation-delay:-0.2s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-amber animate-bounce [animation-delay:-0.1s]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-amber animate-bounce" />
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-border bg-card flex items-center gap-2 shrink-0"
          >
            <Input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about equipment, rates, deposits..."
              maxLength={600}
              className="h-9 text-xs sm:text-sm bg-background"
              aria-label="Message the EquipLoop Live Assistant"
            />
            <Button
              type="submit"
              size="icon"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="h-9 w-9 shrink-0 bg-amber text-graphite hover:bg-amber/90"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </section>
      )}

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={open ? "Close live assistant" : "Open live assistant"}
        aria-expanded={open}
        className="h-13 rounded-full bg-amber text-graphite hover:bg-amber/90 shadow-lg border border-graphite/10 px-4 flex items-center gap-2 font-bold text-sm transition-transform hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
      >
        {open ? (
          <>
            <X className="h-5 w-5" />
            <span>Close</span>
          </>
        ) : (
          <>
            <MessageSquare className="h-5 w-5" />
            <span className="hidden sm:inline">Live Assistant</span>
          </>
        )}
      </button>
    </div>
  );
}
