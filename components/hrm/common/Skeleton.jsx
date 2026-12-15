import { cx } from "@/utils/cx";

export function Skeleton({ className, ...props }) {
  return <div aria-hidden="true" className={cx("animate-pulse rounded-sm bg-muted", className)} {...props} />;
}

export function SkeletonRows({ rows = 3, className }) {
  return (
    <div className={cx("space-y-2", className)} aria-label="กำลังโหลดข้อมูล">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-12" />
      ))}
    </div>
  );
}
