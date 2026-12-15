import { cx } from "@/utils/cx";

export function EmptyState({ title, description, action, className, children, ...props }) {
  return (
    <div className={cx("hrm-empty-state", className)} {...props}>
      {children}
      {title ? <strong className="text-sm font-medium text-foreground">{title}</strong> : null}
      {description ? <span className="text-xs">{description}</span> : null}
      {action ? <div className="mt-2 flex justify-center">{action}</div> : null}
    </div>
  );
}
