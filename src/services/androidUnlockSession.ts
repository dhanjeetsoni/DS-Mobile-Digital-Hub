// WebView session storage survives a reload of the open window, and ends
// when that window is destroyed. Scope the local unlock to the auth session.
const key = "jai_ambey_android_unlock_v1";

export function androidUnlockScope(userId: string, accessToken?: string): string {
  try {
    const payload = accessToken?.split(".")[1];
    if (!payload) return "";
    const session = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    if (session.sub !== userId || typeof session.session_id !== "string" || !session.session_id) return "";
    return JSON.stringify([userId, session.session_id]);
  } catch {
    return "";
  }
}

export function androidSessionUnlocked(scope: string): boolean {
  try { return Boolean(scope && sessionStorage.getItem(key) === scope); }
  catch { return false; }
}

export function rememberAndroidUnlock(scope: string) {
  try {
    if (scope) sessionStorage.setItem(key, scope);
    else sessionStorage.removeItem(key);
  } catch { /* A closed or unavailable WebView storage requires a fresh unlock. */ }
}
