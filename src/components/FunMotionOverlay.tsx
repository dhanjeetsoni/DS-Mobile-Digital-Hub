import React,{useEffect,useRef} from "react";
import {CheckCircle2,Heart,Sparkles,TrendingUp,X} from "lucide-react";

export type AnimationType="celebration"|"saleSuccess"|"customerSmile"|"stockCheck"|"none";
interface FunMotionOverlayProps {
 type:AnimationType;
 eventId?:string;
 title?:string;
 subtitle?:string;
 onComplete?:(eventId?:string)=>void;
 duration?:number;
}

// This is a notification, not a modal. The receipt and counter stay usable
// during the celebration. Parent state updates must not restart its timer.
export const FunMotionOverlay:React.FC<FunMotionOverlayProps>=({
 type,eventId,title,subtitle,onComplete,duration=1800
})=>{
 const latest=useRef(onComplete);
 latest.current=onComplete;
 useEffect(()=>{
  if(type==="none")return;
  const finish=()=>latest.current?.(eventId);
  const quiet=document.documentElement.dataset.retailMotion==="quiet"||window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ms=quiet?Math.min(duration,1000):Math.max(400,Math.min(duration,3000));
  const timer=window.setTimeout(finish,ms);
  // A suspended WebView may defer timers. Never display stale sale
  // feedback when the cashier returns to the app.
  const visibility=()=>{if(document.hidden)finish();};
  const hide=()=>finish();
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pagehide",hide);
  return()=>{window.clearTimeout(timer);document.removeEventListener("visibilitychange",visibility);window.removeEventListener("pagehide",hide);};
 },[type,eventId,duration]);
 if(type==="none")return null;
 const icons={saleSuccess:CheckCircle2,celebration:Sparkles,customerSmile:Heart,stockCheck:TrendingUp};
 const defaults={saleSuccess:"Sale recorded",celebration:"Counter milestone",customerSmile:"Customer saved",stockCheck:"Stock verified"};
 const Icon=icons[type];
 return <aside aria-label="Counter notification" style={{position:"fixed",zIndex:1200,top:"calc(env(safe-area-inset-top, 0px) + 12px)",left:"50%",transform:"translateX(-50%)",width:"min(420px, calc(100% - 24px))",pointerEvents:"none"}}>
  <div style={{display:"flex",alignItems:"center",gap:12,padding:"12px 14px",border:"1px solid var(--accent)",borderRadius:16,background:"var(--card)",color:"var(--ink)",boxShadow:"0 12px 30px rgba(0,0,0,.18)",animation:"funOverlayFade .18s ease forwards"}}>
   <span aria-hidden="true" style={{display:"grid",placeItems:"center",flexShrink:0,width:38,height:38,borderRadius:"50%",background:"#0f9f6e",color:"#fff"}}><Icon size={23}/></span>
   <div role="status" aria-live="polite" style={{flex:1,minWidth:0,overflowWrap:"anywhere"}}>
    <strong style={{fontSize:15}}>{title||defaults[type]}</strong>
    {subtitle&&<div style={{fontSize:12,marginTop:3,color:"var(--ink-soft)"}}>{subtitle}</div>}
   </div>
   <button type="button" aria-label="Dismiss sale animation" title="Dismiss" onClick={()=>latest.current?.(eventId)}
     style={{pointerEvents:"auto",flexShrink:0,display:"grid",placeItems:"center",background:"transparent",color:"var(--ink)",border:0,borderRadius:10,width:36,height:36,cursor:"pointer"}}><X size={19}/></button>
  </div>
 </aside>;
};
