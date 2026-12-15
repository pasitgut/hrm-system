import { cx } from "@/utils/cx";

/**
 * Shared flat surface for grouped content: one border, one radius, no shadow.
 * Pages should compose sections from this instead of re-declaring card classes.
 */
export function Surface({ as: Tag = "section", variant = "default", padded = false, className, children, ...props }) {
  return (
    <Tag
      className={cx(
        "min-w-0 overflow-hidden border text-card-foreground",
        variant === "soft"
          ? "rounded-2xl border-primary/15 bg-primary/[0.04]"
          : variant === "panel"
            ? "rounded-2xl border-border/80 bg-card"
            : "rounded-xl border-border bg-card",
        padded === true && "p-4 sm:p-5",
        padded === "sm" && "p-3",
        padded === "lg" && "p-5 sm:p-6",
        className,
      )}
      {...props}
    >
      {children}
    </Tag>
  );
}

export function SurfaceHeader({ title, description, actions, className, ...props }) {
  return (
    <div className={cx("flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3", className)} {...props}>
      <div className="min-w-0">
        <h2 className="hrm-section-title">{title}</h2>
        {description ? <p className="hrm-section-description">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SurfaceBody({ className, ...props }) {
  return <div className={cx("p-4 sm:p-5", className)} {...props} />;
}
