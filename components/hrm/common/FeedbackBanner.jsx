import { Button } from "@/components/ui/button";
import { cx } from "@/utils/cx";

const tones = {
  success: "border-status-success/30 bg-status-success/10 text-status-success",
  danger: "border-status-danger/30 bg-status-danger/10 text-status-danger",
  warning: "border-status-warning/30 bg-status-warning/10 text-status-warning",
  info: "border-status-info/30 bg-status-info/10 text-status-info",
};

/**
 * Inline feedback for async actions and load errors.
 * Uses role="alert" for errors and role="status" for everything else.
 */
export function FeedbackBanner({ tone = "info", onDismiss, dismissLabel = "ปิด", className, children, ...props }) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cx(
        "flex items-start justify-between gap-3 rounded-md border px-4 py-3 text-xs font-medium leading-5",
        tones[tone] || tones.info,
        className,
      )}
      {...props}
    >
      <span className="min-w-0">{children}</span>
      {onDismiss ? (
        <Button type="button" size="xs" variant="ghost" onClick={onDismiss}>
          {dismissLabel}
        </Button>
      ) : null}
    </div>
  );
}
