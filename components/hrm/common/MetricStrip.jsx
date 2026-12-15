import { cx } from "@/utils/cx";

const metricIconTones = {
  info: "bg-status-info/10 text-status-info",
  success: "bg-status-success/10 text-status-success",
  warning: "bg-status-warning/10 text-status-warning",
  danger: "bg-status-danger/10 text-status-danger",
  neutral: "bg-muted text-muted-foreground",
};

/**
 * One clearly separated metric box. This is the canonical shape for summary
 * numbers across HRM; pages should not re-declare their own stat cards.
 */
export function MetricCard({
  as: Tag = "article",
  size = "md",
  label,
  value,
  hint,
  hintClassName,
  icon: Icon,
  tone = "neutral",
  interactive = false,
  className,
  ...props
}) {
  const isLarge = size === "lg";
  return (
    <Tag
      className={cx(
        "min-w-0 rounded-xl border border-border bg-card text-left",
        isLarge ? "rounded-2xl p-4 sm:p-5" : "p-4",
        interactive && "transition-colors hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    >
      <div className="flex items-center gap-2">
        {Icon ? (
          <span className={cx("grid shrink-0 place-items-center rounded-md", isLarge ? "size-8" : "size-7", metricIconTones[tone] || metricIconTones.neutral)}>
            <Icon className={isLarge ? "size-4.5" : "size-4"} aria-hidden="true" />
          </span>
        ) : null}
        <span className={cx("min-w-0 truncate font-medium text-muted-foreground", isLarge ? "text-sm" : "text-xs")}>{label}</span>
      </div>
      <p className={cx("tracking-tight text-foreground hrm-numeric", isLarge ? "mt-2.5 text-3xl font-medium leading-10" : "mt-2 text-2xl font-semibold leading-8")}>{value}</p>
      {hint ? <p className={cx("mt-1 leading-5 text-muted-foreground", isLarge ? "text-sm" : "text-xs", hintClassName)}>{hint}</p> : null}
    </Tag>
  );
}

// Backwards-compatible aliases: earlier pages imported Metric/MetricBlock.
export const Metric = MetricCard;
export const MetricBlock = MetricCard;

/**
 * Responsive grid of metric boxes. Each item supports
 * { label, value, hint, hintClassName, icon, tone, onClick, active }.
 */
export function MetricStrip({ label, items = [], size = "md", className, children, ...props }) {
  return (
    <section
      aria-label={label}
      className={cx(
        "grid grid-cols-[repeat(auto-fit,minmax(min(100%,10.5rem),1fr))] gap-3",
        className,
      )}
      {...props}
    >
      {items.map(({ key, onClick, active, ...item }) => (
        <MetricCard
          key={key ?? item.label}
          size={size}
          as={onClick ? "button" : "article"}
          type={onClick ? "button" : undefined}
          aria-pressed={onClick ? Boolean(active) : undefined}
          onClick={onClick}
          interactive={Boolean(onClick)}
          className={cx(active && "border-primary/50 bg-primary/5 ring-2 ring-primary/20")}
          {...item}
        />
      ))}
      {children}
    </section>
  );
}
