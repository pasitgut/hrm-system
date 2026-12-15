import { cx } from "@/utils/cx";

/**
 * One consistent toolbar for search, filters, view controls and result counts.
 */
export function Toolbar({ className, children, ...props }) {
  return (
    <div
      className={cx(
        "flex flex-col gap-3 border-b border-border pb-3 xl:flex-row xl:items-end xl:justify-between",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function ToolbarGroup({ className, children, ...props }) {
  return (
    <div className={cx("flex flex-wrap items-end gap-2", className)} {...props}>
      {children}
    </div>
  );
}

export function ToolbarField({ label, className, children, ...props }) {
  return (
    <label className={cx("grid min-w-36 gap-1 text-xs font-medium text-muted-foreground", className)} {...props}>
      {label}
      {children}
    </label>
  );
}

export function ToolbarCount({ children, className, ...props }) {
  return (
    <span className={cx("text-xs text-muted-foreground", className)} aria-live="polite" {...props}>
      {children}
    </span>
  );
}
