import React, { useState } from "react";
import { Loader2, Rocket, X } from "lucide-react";
import type { AppUpdateInfo } from "../services/appVersion";
import { checkDownloadInstallAndRelaunch, detectTauriRuntime, type WindowsUpdateProgress } from "../services/windowsUpdater";

interface UpdateAvailablePillProps {
  info: AppUpdateInfo;
  isAndroid: boolean;
  onDismiss: () => void;
  beforeInstall:()=>Promise<string|null>;
}

export const UpdateAvailablePill: React.FC<UpdateAvailablePillProps> = ({ info, isAndroid, onDismiss, beforeInstall }) => {
  const [progress, setProgress] = useState<WindowsUpdateProgress | null>(null);
  const useNativeFlow = !isAndroid && detectTauriRuntime();

  const [notice,setNotice]=useState("");
  const action=React.useRef(false);
  const guard=React.useRef(beforeInstall);guard.current=beforeInstall;
  const handleClick = async (event: React.MouseEvent) => {
    event.preventDefault();
    if(action.current)return;
    action.current=true;
    setNotice("");
    try{
      const blocked=await guard.current();
      if(blocked){setNotice(blocked);return;}
      if(!useNativeFlow){window.location.assign(info.downloadUrl);return;}
      await checkDownloadInstallAndRelaunch(setProgress,()=>guard.current(),info.version);
    }catch{setNotice("Pending work could not be checked. Try again after sync.");}
    finally{action.current=false;}
  };

  const label = useNativeFlow
    ? progress?.phase === "downloading"
      ? `Download ho raha hai${progress.contentLength ? ` (${Math.round((progress.downloadedBytes / progress.contentLength) * 100)}%)` : "..."}`
      : progress?.phase === "installing"
      ? "Install ho raha hai..."
      : progress?.phase === "error"
      ? `Signed update failed — retry after checking connection and release (${progress.message})`
      : `UPDATE AVAILABLE v${info.version} — Update karein (auto-install)`
    : `UPDATE AVAILABLE v${info.version} — ${isAndroid ? "Download karke Install karein" : "Installer Download karein"}`;

  const busy = progress?.phase === "checking" || progress?.phase === "downloading" || progress?.phase === "installing";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        background: "var(--green-light, rgba(34,197,94,0.12))",
        color: "var(--green, #22c55e)",
        border: "1px solid var(--green-border, rgba(34,197,94,0.35))",
        borderRadius: "999px",
        fontSize: "11px",
        fontWeight: 800,
      }}
      title={info.releaseNotes || `Naya version v${info.version} available (abhi v${info.installedVersion} chal raha hai)`}
    >
      {busy ? <Loader2 size={12} className="spin" /> : <Rocket size={12} />}
      <button type="button" className="btn sm ghost" disabled={busy} onClick={handleClick}>
        {label}
      </button>
      {notice&&<span role="status">{notice}</span>}
      <button
        onClick={onDismiss}
        title="Abhi ke liye chhupao (agli baar app khulne par phir dikhega jab tak update na ho)"
        style={{ background: "none", border: "none", cursor: "pointer", color: "inherit", display: "flex", padding: 0 }}
      >
        <X size={12} />
      </button>
    </div>
  );
};
