import { useEffect, useState, type FormEvent } from "react";
import { Fingerprint, Lock } from "lucide-react";
import { authenticateBiometric, biometricCheck } from "../services/phase6";
import { hasPinConfigured, isBiometricEnabled, readCachedPin, setBiometricEnabled, setMyPin, verifyPin } from "../services/pinAuth";

export function PersonalSecuritySettings({ profileId, android }: { key?: string; profileId: string; android: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof biometricCheck>>>();
  const hasPin = hasPinConfigured(profileId);
  const enabled = isBiometricEnabled(profileId);

  useEffect(() => {
    if (!android) return;
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      const result = await biometricCheck();
      if (active) setStatus(result);
    };
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [android]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (next !== confirm) {
      setMessage("Naya PIN dono jagah same hona chahiye.");
      return;
    }
    setBusy(true);
    try {
      const result = await setMyPin(profileId, next, current || undefined);
      setMessage(result.ok ? "PIN saved." : result.message);
      if (result.ok) { setCurrent(""); setNext(""); setConfirm(""); }
    } finally { setBusy(false); }
  }

  async function toggleFingerprint() {
    if (busy) return;
    if (enabled) {
      setBiometricEnabled(profileId, false);
      setMessage("Fingerprint unlock disabled.");
      return;
    }
    setBusy(true);
    try {
      const availability = await biometricCheck();
      setStatus(availability);
      if (!availability.isAvailable) return;
      if (!readCachedPin(profileId) && !await verifyPin(profileId, current)) {
        setMessage("Enter your current PIN to enable fingerprint on this device.");
        return;
      }
      await authenticateBiometric("Enable fingerprint unlock for Jai Ambey");
      setBiometricEnabled(profileId, true);
      setCurrent("");
      setMessage(isBiometricEnabled(profileId) ? "Fingerprint unlock enabled." : "Fingerprint setup could not be saved. Verify your PIN and retry.");
    } catch {
      setMessage("Fingerprint verification did not finish. Try again.");
    } finally { setBusy(false); }
  }

  return <div className="formgrid">
    <form className="formgrid field full" onSubmit={save}>
      {hasPin && <label className="field">Current PIN<input type="password" inputMode="numeric" maxLength={4} value={current} onChange={event => setCurrent(event.target.value)} /></label>}
      <label className="field">New PIN<input type="password" inputMode="numeric" maxLength={4} value={next} onChange={event => setNext(event.target.value)} /></label>
      <label className="field">Confirm new PIN<input type="password" inputMode="numeric" maxLength={4} value={confirm} onChange={event => setConfirm(event.target.value)} /></label>
      <div className="field full"><button type="submit" className="btn primary sm" disabled={busy || next.length !== 4}><Lock size={14} /> Save PIN</button></div>
    </form>
    {android && <div className="field full">
      <h3>Fingerprint unlock</h3>
      {!hasPin && <p className="hint">Set your personal PIN above first.</p>}
      {hasPin && status?.isAvailable === false && !enabled && <p className="hint">{status.errorCode === "biometryNotEnrolled" ? "Add a fingerprint in Android Settings, then return here." : "Check fingerprint enrollment in Android Settings and try again."}</p>}
      {hasPin && !enabled && !readCachedPin(profileId) && <p className="hint">Enter your current PIN above to set up this device.</p>}
      <button type="button" className="btn sm" disabled={!hasPin || busy} onClick={() => void toggleFingerprint()}>
        <Fingerprint size={16} /> {enabled ? "Turn off fingerprint unlock" : "Enable fingerprint unlock"}
      </button>
    </div>}
    {message && <p className="hint field full" role="status">{message}</p>}
  </div>;
}
