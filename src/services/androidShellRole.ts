// Dedicated Android shells restrict entry; server authorization remains authoritative.
export function roleAllowedInAndroidShell(shell: unknown, role: unknown): boolean {
  if (shell === "staff") return role === "staff";
  if (shell === "owner") return role === "owner" || role === "manager";
  return shell === undefined || shell === "" || shell === "mobile";
}
