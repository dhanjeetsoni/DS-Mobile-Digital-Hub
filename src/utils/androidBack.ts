declare global {
  interface Window {
    jaiAmbeyHandleAndroidBack?: () => boolean;
  }
}

/** Close only the top visible popup using its existing exit control. */
export function dismissAndroidPopup(): boolean {
  const wrappers=".overlay, .modal-backdrop, dialog[open]";
  const popups = [...document.querySelectorAll<HTMLElement>(wrappers+", [aria-modal='true']")].filter(element =>
    (element.matches(wrappers)||!element.closest(wrappers)) &&
    element.getClientRects().length && getComputedStyle(element).visibility !== "hidden" &&
    element.getAttribute("aria-hidden") !== "true",
  );
  const topLayers = popups.filter(element=>!popups.some(other=>other!==element&&element.contains(other)));
  const zIndex = (element: HTMLElement) => Number(getComputedStyle(element).zIndex) || 0;
  const centered = document.elementsFromPoint(innerWidth/2,innerHeight/2)
    .map(element=>element.closest(wrappers))
    .find(element=>topLayers.includes(element as HTMLElement));
  const popup = (centered as HTMLElement|undefined) ?? topLayers.sort((a,b)=>zIndex(a)-zIndex(b)).at(-1);
  if (!popup) return false;
  const controls = [...popup.querySelectorAll<HTMLButtonElement>("button")];
  const visible = (button: HTMLButtonElement) =>
    button.getClientRects().length && getComputedStyle(button).visibility !== "hidden";
  const label = (button: HTMLButtonElement) =>
    (button.getAttribute("aria-label") || button.title || button.textContent || "").trim();
  const closer = controls.find(button=>visible(button)&&button.hasAttribute("data-android-back")) ??
    controls.find(button=>visible(button)&&button.closest(".modal-head,.modal-header,header")&&
      (/^(?:close(?:\b|$)|cancel(?:\b|$)|[×✕✖])/.test(label(button).toLowerCase()) ||
       (!label(button)&&button.querySelector(".lucide-x")))) ??
    controls.find(button=>visible(button)&&/^(?:cancel|close|[×✕✖])$/i.test(label(button)));
  // A disabled close control means the popup is saving. Keep it on screen.
  closer?.click();
  return true;
}
