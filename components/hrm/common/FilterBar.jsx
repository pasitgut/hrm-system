import { cx } from "@/utils/cx";

/**
 * Compact, rectangular filter controls shared by list views.
 * Pass `tab` when the filters behave as tabs (keeps role="tab" semantics).
 */
export function FilterBar({ label, tab = false, className, children, ...props }) {
  return (
    <div
      role={tab ? "tablist" : "group"}
      aria-label={label}
      className={cx("flex flex-wrap gap-2", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function FilterButton({
  selected = false,
  count,
  tab = false,
  className,
  children,
  ...props
}) {
  return (
    <button
      type="button"
      role={tab ? "tab" : undefined}
      aria-selected={tab ? selected : undefined}
      aria-pressed={tab ? undefined : selected}
      className={cx(
        "inline-flex min-h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children}
      {count != null ? (
        <span
          className={cx(
            "rounded-sm px-1.5 py-0.5 text-xs font-medium leading-4",
            selected ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}
