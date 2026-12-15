import { cx } from "@/utils/cx";

/**
 * Label/value row used inside request dialogs and detail panels.
 */
export function SummaryRow({ label, value, tone, icon: Icon, className, children, ...props }) {
  return (
    <div
      className={cx(
        "flex items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs leading-5",
        tone === "primary" && "border-primary/20 bg-primary/5",
        className,
      )}
      {...props}
    >
      <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
        {Icon ? <Icon className={cx("size-4 shrink-0", tone === "primary" ? "text-primary" : "text-muted-foreground")} aria-hidden="true" /> : null}
        <span className="min-w-0">{label}</span>
      </span>
      <span className={cx("min-w-0 text-right font-medium text-foreground", tone === "primary" && "text-primary", tone === "danger" && "text-status-danger", tone === "success" && "text-status-success")}>
        {children ?? value}
      </span>
    </div>
  );
}
