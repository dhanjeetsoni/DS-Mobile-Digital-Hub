/** AURA visual effects only. No handler intercepts clicks, navigation or business state. */
const RIPPLE_TARGET = "button.btn.primary,button.retail-action-primary,button.retail-action-secondary,.retail-quick-rail button,button.bottom-tab-btn,button.aura-motion-preview-trigger";
const REVEAL_TARGET = ".retail-hero-copy h2,.section-head h2,.retail-metrics .big";
const activeReveals = new Set<Animation>();

export function allowsAuraMotion(root: HTMLElement): boolean {
  return !!root.dataset.theme?.startsWith("aura") &&
    root.dataset.retailMotion !== "quiet" &&
    !document.hidden &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Short, bounded leaf-only animation so no fixed dialog becomes clipped,
 * no route is remounted, and no navigation waits for animation completion. */
export function animateAuraRoute(page: HTMLElement | null): () => void {
  if (!page || !allowsAuraMotion(document.documentElement)) return () => {};
  const cinematic = document.documentElement.dataset.retailMotion === "cinematic";
  // No whole-page transform, screenshot transition, or animation per product.
  const animations: Animation[] = [];
  for (const target of Array.from(page.querySelectorAll<HTMLElement>(REVEAL_TARGET)).slice(0,cinematic?8:5)) {
    if (typeof target.animate !== "function" || !target.getClientRects().length) continue;
    let animation:Animation;
    try {
      animation=target.animate(
        [{opacity:.76,translate:"0 4px"},{opacity:1,translate:"0 0"}],
        {duration:cinematic?320:210,delay:Math.min(animations.length*(cinematic?22:12),88),easing:"cubic-bezier(.16,1,.3,1)"}
      );
    } catch { continue; } // Older WebViews keep the instant static route.
    animations.push(animation);
    activeReveals.add(animation);
    const forget = () => activeReveals.delete(animation);
    animation.addEventListener("finish",forget,{once:true});
    animation.addEventListener("cancel",forget,{once:true});
  }
  return () => animations.forEach(animation=>{activeReveals.delete(animation);animation.cancel();});
}

/** Touch feedback only after the actual cart state changes; never predicts a sale. */
function animateAuraCartChange(page: HTMLElement): () => void {
  if(!allowsAuraMotion(document.documentElement))return ()=>{};
  const animations:Animation[]=[];
  const cartSummary=page.querySelector("#pos-cart-section");
  const totalRow=Array.from(cartSummary?.querySelectorAll(".kv")||[]).find(row=>row.firstElementChild?.textContent?.trim()==="Net Grand Total:");
  const targets=[totalRow?.querySelector<HTMLElement>("b"),page.querySelector<HTMLElement>(".mobile-cart-bar-total")];
  for(const target of targets){
    if(!target)continue;
    const rect=target.getBoundingClientRect();
    if(!rect.width||!rect.height||rect.bottom<0||rect.top>window.innerHeight||typeof target.animate!=="function")continue;
    try {
      const animation=target.animate(
        [{scale:1},{scale:1.045,offset:.42},{scale:1}],
        {duration:260,easing:"cubic-bezier(.2,.7,.3,1)"});
      animations.push(animation);activeReveals.add(animation);
      const forget=()=>activeReveals.delete(animation);
      animation.addEventListener("finish",forget,{once:true});
      animation.addEventListener("cancel",forget,{once:true});
    }catch{/* Older WebViews keep the current total immediately visible. */}
  }
  return ()=>animations.forEach(animation=>{activeReveals.delete(animation);animation.cancel();});
}

export function installAuraMotion(): () => void {
  const root=document.documentElement;
  const ripples=new Map<HTMLButtonElement,ReturnType<typeof setTimeout>>();
  const clearRipple=(button:HTMLButtonElement)=>{
    const timer=ripples.get(button);
    if(timer!==undefined)clearTimeout(timer);
    ripples.delete(button);
    delete button.dataset.auraRipple;
    for(const property of ["--aura-ripple-x","--aura-ripple-y","--aura-ripple-size"])button.style.removeProperty(property);
  };
  const renderRipple=(button:HTMLButtonElement,x?:number,y?:number)=>{
    if(!allowsAuraMotion(root)||button.disabled||button.getAttribute("aria-disabled")==="true")return;
    const rect=button.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    button.style.setProperty("--aura-ripple-x", `${x===undefined?rect.width/2:x-rect.left}px`);
    button.style.setProperty("--aura-ripple-y", `${y===undefined?rect.height/2:y-rect.top}px`);
    button.style.setProperty("--aura-ripple-size", `${2*Math.hypot(rect.width,rect.height)}px`);
    button.dataset.auraRipple=button.dataset.auraRipple==="a"?"b":"a";
    const old=ripples.get(button);
    if(old!==undefined)clearTimeout(old);
    // Fallback for older WebViews and interrupted CSS animations.
    ripples.set(button,setTimeout(()=>clearRipple(button),600));
  };
  const onPress=(event:PointerEvent)=>{
    if(!(event.target instanceof Element)||event.button!==0)return;
    const button=event.target.closest<HTMLButtonElement>(RIPPLE_TARGET);
    if(button)renderRipple(button,event.clientX,event.clientY);
  };
  const onKey=(event:KeyboardEvent)=>{
    if(event.repeat||(event.key!=="Enter"&&event.key!==" ")||!(event.target instanceof HTMLButtonElement))return;
    if(event.target.matches(RIPPLE_TARGET))renderRipple(event.target);
  };
  const onAnimationEnd=(event:AnimationEvent)=>{
    if(!(event.target instanceof HTMLButtonElement)||!event.animationName.startsWith("jam-aura-ripple-"))return;
    if(event.animationName.endsWith(event.target.dataset.auraRipple||"!"))clearRipple(event.target);
  };
  const syncMotion=()=>{
    root.dataset.auraSuspended=document.hidden?"true":"false";
    if(allowsAuraMotion(root))return;
    ripples.forEach((_,button)=>clearRipple(button));
    activeReveals.forEach(animation=>animation.cancel());
    activeReveals.clear();
  };
  // Track only the displayed POS cart summary after React commits its actual
  // values. No access to the application's accounts, business state or storage.
  // Other routes return immediately; one check per mutation batch, not per SKU.
  let priorCartText:string|null=null;
  let wasSell=false;
  let stopCartFeedback=()=>{};
  const syncCart=()=>{
    const page=document.getElementById("page");
    if(page?.dataset.currentPage!=="sell"){
      if(wasSell){stopCartFeedback();priorCartText=null;wasSell=false;}
      return;
    }
    const text=page.querySelector(".mobile-cart-bar")?.textContent||"";
    if(wasSell&&text!==priorCartText){
      stopCartFeedback();
      if(text)stopCartFeedback=animateAuraCartChange(page);
    }
    priorCartText=text;
    wasSell=true;
  };
  const cartObserver=new MutationObserver(syncCart);
  cartObserver.observe(document.body,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:["data-current-page"]});
  syncCart();
  const preferences=window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const observer=new MutationObserver(syncMotion);
  observer.observe(root,{attributes:true,attributeFilter:["data-theme","data-retail-motion"]});
  preferences?.addEventListener?.("change",syncMotion);
  document.addEventListener("visibilitychange",syncMotion);
  document.addEventListener("pointerdown",onPress,{passive:true});
  document.addEventListener("keydown",onKey);
  document.addEventListener("animationend",onAnimationEnd);
  syncMotion();
  return ()=>{
    observer.disconnect();
    cartObserver.disconnect();
    stopCartFeedback();
    preferences?.removeEventListener?.("change",syncMotion);
    document.removeEventListener("visibilitychange",syncMotion);
    document.removeEventListener("pointerdown",onPress);
    document.removeEventListener("keydown",onKey);
    document.removeEventListener("animationend",onAnimationEnd);
    ripples.forEach((_,button)=>clearRipple(button));
    activeReveals.forEach(animation=>animation.cancel());
    activeReveals.clear();
  };
}
