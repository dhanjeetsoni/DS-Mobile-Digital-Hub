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

export function counterNoticeDuration(duration:number,quiet:boolean):number{
 const bounded=Math.max(400,Math.min(Number.isFinite(duration)?duration:1800,3000));
 return quiet?Math.min(bounded,1000):bounded;
}

// Notification, not a modal: only the dismiss button receives pointer events.
// No animation event is responsible for closing it; the timer always wins.
export const FunMotionOverlay:React.FC<FunMotionOverlayProps>=({
 type,eventId,title,subtitle,onComplete,duration=1800
})=>{
 const latest=useRef(onComplete);
 const finishRef=useRef<()=>void>(()=>{});
 latest.current=onComplete;
 const quiet=document.documentElement.dataset.retailMotion==="quiet"||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
 const ms=counterNoticeDuration(duration,!!quiet);
 useEffect(()=>{
  if(type==="none")return;
  let completed=false;
  const finish=()=>{if(completed)return;completed=true;latest.current?.(eventId);};
  finishRef.current=finish;
  const timer=window.setTimeout(finish,counterNoticeDuration(duration,!!(document.documentElement.dataset.retailMotion==="quiet"||window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)));
  // A suspended WebView may defer timers. Never display stale sale feedback
  // when the cashier returns to the app.
  const visibility=()=>{if(document.hidden)finish();};
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pagehide",finish);
  return()=>{completed=true;window.clearTimeout(timer);document.removeEventListener("visibilitychange",visibility);window.removeEventListener("pagehide",finish);};
 },[type,eventId,duration]);
 if(type==="none")return null;
 const icons={saleSuccess:CheckCircle2,celebration:Sparkles,customerSmile:Heart,stockCheck:TrendingUp};
 const defaults={saleSuccess:"Sale recorded",celebration:"Counter milestone",customerSmile:"Customer saved",stockCheck:"Stock verified"};
 const Icon=icons[type];
 return <aside aria-label="Counter notification" className="counter-notification">
  <div key={eventId??type} className="counter-notification-card" style={{"--notice-ms":`${ms}ms`} as React.CSSProperties}>
   <span aria-hidden="true" className="counter-notification-icon">
    <span className="counter-notification-ring"/>
    <Icon size={23}/>
    <span className="counter-notification-spark spark-one"/><span className="counter-notification-spark spark-two"/><span className="counter-notification-spark spark-three"/>
   </span>
   <div role="status" aria-live="polite" className="counter-notification-copy">
    <strong>{title||defaults[type]}</strong>
    {subtitle&&<div className="counter-notification-subtitle">{subtitle}</div>}
   </div>
   <button type="button" aria-label="Dismiss sale animation" title="Dismiss" className="counter-notification-dismiss" onClick={()=>finishRef.current()}><X size={19}/></button>
   <span aria-hidden="true" className="counter-notification-progress"/>
  </div>
 </aside>;
};
