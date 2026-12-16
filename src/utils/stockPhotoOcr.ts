import {processAccessoryOcr,type OcrAccessoryResult} from "./aiOcr";
import {printedPhoneModels} from "./glassStock";
import {validMoney} from "./counterValidation";

export async function readStockPhoto(image: string, original?: Blob, checkLocalModels=false): Promise<OcrAccessoryResult> {
  let cloud: OcrAccessoryResult | undefined;
  let cloudError: unknown;
  try {
    cloud = await processAccessoryOcr(image, AbortSignal.timeout(18_000));
  } catch (error) {
    cloudError = error;
  }
  if (cloud && (!checkLocalModels || cloud.compatibleModels.length)) return cloud;

  // The device can recover exact printed facts while Gemini is unavailable.
  try {
    const {readInvoiceImageWords} = await import("./deviceInvoiceImage");
    const imageBlob = original ?? await (await fetch(image)).blob();
    const words = await readInvoiceImageWords(imageBlob);
    const text = words.map(word=>word.text).join(" ");
    const mrpLabel = text.match(/\bM\.?\s*R\.?\s*P\.?(?:\s*\(incl\.[^)]+\))?\s*[:=]?\s*(?:₹|INR|Rs\.?)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?![\d.])/i);
    const printedMrp = mrpLabel ? Number(mrpLabel[1].replace(/,/g,"")) : undefined;
    const labelledValue = (label: RegExp) => {
      const ix = words.findIndex(word=>label.test(word.text));
      const anchor = words[ix];
      return anchor ? words.slice(ix + 1).filter(word =>
        Math.abs(word.top-anchor.top) < anchor.height*0.6 && word.left>=anchor.right
      ).sort((a,b)=>a.left-b.left).map(word=>word.text).join(" ").replace(/^[:=]\s*/,"").slice(0,100) : "";
    };
    const brand = cloud?.brand || labelledValue(/^brand[:=]?$/i);
    const productName = cloud?.productName || labelledValue(/^product[:=]$/i);
    const compatibleModels = printedPhoneModels(text);
    const mrp = cloud?.printedMrp ?? (validMoney(printedMrp) && printedMrp>0 && printedMrp<=100_000_000 ? printedMrp : undefined);
    if (cloud || brand || productName || compatibleModels.length || mrp) {
      return {...cloud, brand, productName, category:cloud?.category??"", compatibleModels, printedMrp:mrp};
    }
  } catch {
    if (cloud) return cloud;
  }
  throw cloudError instanceof Error ? cloudError : new Error("Product details could not be read. Check the label or enter them manually.");
}
