import React, {useEffect,useRef} from "react";
import "../aura-motion-extras.css";
import { ArrowRight, ShoppingBag, PackageCheck, ScanLine, Sparkles, Receipt, ChartNoAxesCombined, CreditCard, Barcode, Check, Boxes } from "lucide-react";

type Props={kind:"dashboard"|"sell"|"products";title:string;subtitle:string;detail:string;onPrimary?:()=>void;onSecondary?:()=>void;primaryLabel?:string;secondaryLabel?:string};
/** Decorative, screen-specific retail illustrations; no simulated business data. */
function ModuleArtwork({kind}:Pick<Props,"kind">){
 return <div className={"aura-module-art aura-module-"+kind}>
  {kind==="dashboard"?<>
   <div className="aura-art-panel aura-sales-panel"><ChartNoAxesCombined size={16}/><div className="aura-sales-bars">{[42,67,49,84,71,100].map((height,i)=><span key={i} style={{height:height+"%","--bar-delay":i*65+"ms"} as React.CSSProperties}/>)}</div></div>
   <div className="aura-art-panel aura-art-signal"><span/><span/><span/><Check size={15}/></div>
  </>:kind==="sell"?<>
   <div className="aura-art-panel aura-pay-card"><CreditCard size={23}/><span/><span/></div>
   <div className="aura-art-panel aura-printout"><Receipt size={15}/><i/><i/><i/><span className="aura-print-edge"/></div>
   <div className="aura-pay-wave"><span/><span/></div>
  </>:<>
   <div className="aura-art-panel aura-package-stack"><div><Boxes size={22}/></div><div><PackageCheck size={19}/></div></div>
   <div className="aura-art-panel aura-barcode-panel"><Barcode size={37}/><span className="aura-barcode-beam"/></div>
  </>}
 </div>;
}
export function RetailHero({kind,title,subtitle,detail,onPrimary,onSecondary,primaryLabel,secondaryLabel}:Props){
 const artRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const art=artRef.current;
  if(!art||typeof IntersectionObserver==="undefined")return;
  const observer=new IntersectionObserver(([entry])=>{art.dataset.auraVisible=entry.isIntersecting?"true":"false";},{threshold:0});
  observer.observe(art);
  return ()=>observer.disconnect();
 },[]);
 return <section className={"retail-hero retail-hero-"+kind} aria-label={title}>
  <div className="retail-hero-copy">
   <span className="retail-eyebrow"><Sparkles size={14}/> DS MOBILE · RETAIL WORKSPACE</span>
   <h2>{title}</h2><p>{subtitle}</p>
   <span className="retail-hero-detail">{detail}</span>
   {(onPrimary||onSecondary)&&<div className="retail-hero-actions">
    {onPrimary&&<button type="button" onClick={onPrimary} className="retail-action-primary">{primaryLabel}<ArrowRight size={17}/></button>}
    {onSecondary&&<button type="button" onClick={onSecondary} className="retail-action-secondary">{secondaryLabel}</button>}
   </div>}
  </div>
  <div className="retail-art" ref={artRef} aria-hidden="true">
   <div className="aura-art-halo"/><div className="aura-orbit-glint"/>
   <div className="retail-orbit retail-orbit-one"/><div className="retail-orbit retail-orbit-two"/>
   <div className="retail-pedestal"/>
   <div className="retail-phone"><div className="retail-phone-camera"/><div className="retail-phone-screen"><span className="aura-screen-scan"/><ShoppingBag size={36} className="retail-legacy-icon"/>{kind==="dashboard"?<ChartNoAxesCombined size={36} className="aura-module-icon"/>:kind==="sell"?<ShoppingBag size={36} className="aura-module-icon"/>:<Boxes size={36} className="aura-module-icon"/>}<i/><i/><i/><div className="retail-phone-tile"><Receipt size={18}/><span/></div></div></div>
   <div className="retail-float retail-float-stock"><PackageCheck size={26}/></div>
   <div className="retail-float retail-float-scan"><ScanLine size={24}/></div>
   <ModuleArtwork kind={kind}/>
   <div className="retail-spark retail-spark-one">✦</div><div className="retail-spark retail-spark-two">✧</div>
  </div>
 </section>;
}
export type RetailMotion="cinematic"|"balanced"|"quiet";
const KEY="dsmdh_retail_motion_v1";
export function getRetailMotion():RetailMotion{try{const v=localStorage.getItem(KEY);return v==="cinematic"||v==="quiet"?v:"balanced";}catch{return "balanced";}}
export function applyRetailMotion(value:RetailMotion){document.documentElement.dataset.retailMotion=value;try{localStorage.setItem(KEY,value);}catch{}}
