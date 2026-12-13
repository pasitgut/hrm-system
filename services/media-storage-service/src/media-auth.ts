import {
  canApproveLeave,
  canCreateEmployees,
  canCreateOwnAssetRequests,
  canManageAssets,
  canManageAssetTemplates,
  canManageFeedback,
  canManageOwnLeaveRequests,
  canUpdateEmployeeProfiles,
} from "@hrm/auth/permissions";
import type { CloudinaryScope } from "@hrm/contracts";

export function canUploadMediaScope(permissions: unknown, scope: CloudinaryScope): boolean {
  if (scope === "asset" || scope === "signature") {
    return canCreateOwnAssetRequests(permissions) || canManageAssets(permissions);
  }
  if (scope === "leave") {
    return canManageOwnLeaveRequests(permissions) || canApproveLeave(permissions);
  }
  if (scope === "avatar") {
    return canCreateEmployees(permissions) || canUpdateEmployeeProfiles(permissions);
  }
  if (scope === "feedback") {
    return canManageFeedback(permissions);
  }
  return canManageAssetTemplates(permissions) || canManageAssets(permissions);
}
