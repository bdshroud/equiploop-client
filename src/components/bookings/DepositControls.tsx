"use client";

import * as React from "react";
import { ShieldCheck, Undo2, CircleDollarSign } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency } from "@/lib/utils";
import { apiErrorMessage, fetchApi } from "@/lib/api";
import { captureDepositSchema } from "@/lib/schemas";
import type { DepositStatus } from "@/types";
import { toast } from "sonner";

export interface DepositBadgeProps {
  depositStatus?: DepositStatus;
  depositAmount?: number;
  depositCapturedAmount?: number;
  securityDeposit?: number;
}

export function DepositStatusBadge({
  depositStatus,
  depositAmount,
  depositCapturedAmount = 0,
  securityDeposit,
}: DepositBadgeProps) {
  const effectiveAmount = Number(depositAmount ?? securityDeposit ?? 0);
  const status: DepositStatus = depositStatus ?? (effectiveAmount > 0 ? "NONE" : "NONE");

  const badge = (() => {
    switch (status) {
      case "AUTHORIZED":
        return (
          <Badge variant="info" className="text-[10px] font-bold">
            Hold Authorized
          </Badge>
        );
      case "RELEASED":
        return (
          <Badge variant="success" className="text-[10px] font-bold">
            Released
          </Badge>
        );
      case "PARTIALLY_CAPTURED":
        return (
          <Badge variant="amber" className="text-[10px] font-bold">
            Partial Capture
          </Badge>
        );
      case "CAPTURED":
        return (
          <Badge variant="destructive" className="text-[10px] font-bold">
            Captured
          </Badge>
        );
      case "FAILED":
        return (
          <Badge variant="destructive" className="text-[10px] font-bold">
            Hold Failed
          </Badge>
        );
      case "NONE":
      default:
        return (
          <Badge variant="outline" className="text-[10px] text-muted-foreground">
            None
          </Badge>
        );
    }
  })();

  return (
    <div className="space-y-0.5">
      {badge}
      {effectiveAmount > 0 && (
        <div className="text-[10px] text-muted-foreground whitespace-nowrap">
          Hold: <span className="font-semibold text-foreground">{formatCurrency(effectiveAmount)}</span>
        </div>
      )}
      {(status === "PARTIALLY_CAPTURED" || status === "CAPTURED") && depositCapturedAmount > 0 && (
        <div className="text-[10px] text-amber-text font-semibold whitespace-nowrap">
          Captured: {formatCurrency(depositCapturedAmount)}
        </div>
      )}
    </div>
  );
}

interface DepositControlsProps {
  bookingId: string;
  equipmentTitle: string;
  depositStatus?: DepositStatus;
  depositAmount?: number;
  securityDeposit?: number;
  onUpdated: () => void;
}

export function DepositControls({
  bookingId,
  equipmentTitle,
  depositStatus,
  depositAmount,
  securityDeposit,
  onUpdated,
}: DepositControlsProps) {
  const effectiveAmount = Number(depositAmount ?? securityDeposit ?? 0);
  const [releaseOpen, setReleaseOpen] = React.useState(false);
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [captureAmount, setCaptureAmount] = React.useState<string>(
    effectiveAmount > 0 ? String(effectiveAmount) : ""
  );
  const [captureReason, setCaptureReason] = React.useState<string>("");
  const [formError, setFormError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setCaptureAmount(effectiveAmount > 0 ? String(effectiveAmount) : "");
  }, [effectiveAmount, captureOpen]);

  // Only authorized holds with a positive deposit amount can be released or captured
  if (depositStatus !== "AUTHORIZED" || effectiveAmount <= 0) {
    return null;
  }

  const handleRelease = async () => {
    try {
      setSubmitting(true);
      await fetchApi(`/bookings/${bookingId}/deposit/release`, {
        method: "POST",
      });
      toast.success("Security deposit hold released.");
      setReleaseOpen(false);
      onUpdated();
    } catch (err) {
      toast.error(apiErrorMessage(err, "Failed to release deposit hold"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCapture = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const parsed = captureDepositSchema.safeParse({
      amount: captureAmount.trim() === "" ? undefined : Number(captureAmount),
      reason: captureReason,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || "Please check the capture details.");
      return;
    }

    const amountToCapture = parsed.data.amount ?? effectiveAmount;
    if (amountToCapture > effectiveAmount) {
      setFormError(
        `Capture amount cannot exceed the authorized deposit (${formatCurrency(effectiveAmount)}).`
      );
      return;
    }

    try {
      setSubmitting(true);
      await fetchApi(`/bookings/${bookingId}/deposit/capture`, {
        method: "POST",
        body: JSON.stringify({
          amount: amountToCapture,
          reason: parsed.data.reason,
        }),
      });
      toast.success(
        amountToCapture < effectiveAmount
          ? `Partially captured ${formatCurrency(amountToCapture)} from deposit.`
          : `Captured full deposit of ${formatCurrency(amountToCapture)}.`
      );
      setCaptureOpen(false);
      setCaptureReason("");
      onUpdated();
    } catch (err) {
      const msg = apiErrorMessage(err, "Failed to capture deposit");
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setReleaseOpen(true)}
        className="text-[11px] h-7 px-2 gap-1 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 font-semibold"
        title="Release security deposit hold"
      >
        <Undo2 className="h-3 w-3" />
        <span>Release</span>
      </Button>

      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setFormError(null);
          setCaptureOpen(true);
        }}
        className="text-[11px] h-7 px-2 gap-1 text-amber-text border-amber/40 hover:bg-amber/10 font-semibold"
        title="Capture full or partial security deposit"
      >
        <CircleDollarSign className="h-3 w-3" />
        <span>Capture</span>
      </Button>

      {/* Release Confirmation Dialog */}
      <AlertDialog open={releaseOpen} onOpenChange={setReleaseOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              Release Security Deposit Hold?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This will cancel the authorized hold of{" "}
              <strong className="text-foreground">{formatCurrency(effectiveAmount)}</strong>{" "}
              for <strong className="text-foreground">{equipmentTitle}</strong> and release the
              funds back to the renter. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleRelease();
              }}
              disabled={submitting}
              className="bg-emerald-600 text-white hover:bg-emerald-700 font-semibold"
            >
              {submitting ? "Releasing..." : "Confirm Release"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Partial / Full Capture Dialog */}
      <Dialog open={captureOpen} onOpenChange={setCaptureOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CircleDollarSign className="h-5 w-5 text-amber-text" />
              Capture Security Deposit
            </DialogTitle>
            <DialogDescription>
              Capture part or all of the{" "}
              <strong className="text-foreground">{formatCurrency(effectiveAmount)}</strong>{" "}
              hold for <strong className="text-foreground">{equipmentTitle}</strong> due to
              damage, cleaning, or late fees.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleCapture(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor={`capture-amount-${bookingId}`}
                className="text-xs font-semibold text-foreground"
              >
                Amount to Capture (max {formatCurrency(effectiveAmount)})
              </label>
              <Input
                id={`capture-amount-${bookingId}`}
                type="number"
                step="0.01"
                min="0.01"
                max={effectiveAmount}
                value={captureAmount}
                onChange={(e) => setCaptureAmount(e.target.value)}
                placeholder={String(effectiveAmount)}
                disabled={submitting}
                required
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor={`capture-reason-${bookingId}`}
                className="text-xs font-semibold text-foreground"
              >
                Reason for Capture
              </label>
              <Textarea
                id={`capture-reason-${bookingId}`}
                value={captureReason}
                onChange={(e) => setCaptureReason(e.target.value)}
                placeholder="Describe damage, missing accessories, or late return fees..."
                rows={3}
                maxLength={500}
                disabled={submitting}
                required
              />
            </div>

            {formError && (
              <p className="text-xs font-medium text-destructive">{formError}</p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCaptureOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="bg-amber text-graphite hover:bg-amber/90 font-bold"
              >
                {submitting ? "Capturing..." : "Confirm Capture"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
