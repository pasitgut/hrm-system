// Phase 3 P3-08: shared client logout via POST /api/auth/logout (replaces
// the former logoutAction Server Action in HrmShell and meeting workspace).
export async function logout(): Promise<void> {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } catch {
    // Even if the request fails, leave the protected UI.
  }
  window.location.href = "/login";
}
