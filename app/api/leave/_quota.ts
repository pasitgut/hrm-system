// Single implementation lives in @hrm/leave-domain (packages migration);
// kept as a wrapper because route handlers import this path.
export { checkLeaveQuota, type QuotaCheckFailure } from "@hrm/leave-domain";
