import {purchaseDocumentMime,purchaseFileLimit} from "../../supabase/functions/ai-gateway/purchase-document";
import type {PhotoBox,PurchaseInvoiceDraft} from "./purchaseInvoiceDraft";
import {normalizePhotoBox} from "./purchaseInvoiceDraft";
import {productKey} from "./glassStock";
export const BILL_PAYMENTS=["Paid Cash","Paid Online","Purchased on Credit (Udhaar)"] as const;
export type BillPayment=(typeof BILL_PAYMENTS)[number];
export type BillReviewLine={id:string;name:string;brand:string;category:string;quantity:number|null;unitsPerBillUnit?:number|null;printedRate:number|null;printedUnit?:string;printedLineAmount?:number;printedDiscountPercent?:number;gstPercent:number|null;landedCost:number|null;landedLineTotal?:number|null;sellingPrice:number|null;confidentialPrice:number|null;mrp:number|null;existingId:string;serialized:boolean;photo:string;photoVerified:boolean;verified:boolean;photoRequired?:boolean};
export type BillReviewPayload={supplier:string;invoiceRef:string;invoiceDate:string;billTotal:number|null;payment:BillPayment|"";reviewed:boolean;lines:BillReviewLine[]};
export type BillReviewRecord={id:string;hash:string;revision:number;status:"needs_verification"|"posted";payload:BillReviewPayload;purchaseId?:string|null;discardPending?:boolean};
export type BillReviewSummary={id:string;revision:number;status:BillReviewRecord["status"];supplier:string;invoiceRef:string;invoiceDate:string;total:number|null;lineCount:number;updatedAt:string;purchaseId?:string|null;discardPending?:boolean};
export const blankLine=(id:string):BillReviewLine=>({id,name:"",brand:"",category:"General",quantity:null,printedRate:null,gstPercent:null,landedCost:null,sellingPrice:null,confidentialPrice:null,mrp:null,existingId:"",serialized:false,photo:"",photoVerified:false,verified:false});
export const emptyReview=():BillReviewPayload=>({supplier:"",invoiceRef:"",invoiceDate:"",billTotal:null,payment:"",reviewed:false,lines:[]});
export const serializedCategory=(s:string)=>/^(new mobile|second-hand mobile|mobile phones?|smartphones?|keypad phones?|mobiles?)$/i.test(s.trim());
export function reviewFromOcr(draft:PurchaseInvoiceDraft,makeId:()=>string):BillReviewPayload{
 return {...emptyReview(),supplier:draft.supplier,invoiceRef:draft.invoiceRef,invoiceDate:draft.invoiceDate,billTotal:draft.total,lines:draft.lines.map(x=>({...blankLine(makeId()),name:x.name,brand:x.brand||"",category:x.category||"General",quantity:Number.isSafeInteger(x.quantity)&&Number(x.quantity)>0?x.quantity:null,printedRate:x.unitPrice,printedUnit:x.unit,printedLineAmount:x.lineAmount,printedDiscountPercent:x.discountPercent,gstPercent:x.gstPercent,serialized:serializedCategory(x.category||"")}))};
}
const isMoney=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=100000000&&Math.abs(n*100-Math.round(n*100))<0.00001;
export function needsBillUnitMapping(unit?: string) {
 const printed=unit?.trim();
 return !!printed && !/^(pcs?|pieces?|nos?\.?|units?)$/i.test(printed);
}
export function invoiceStockQuantity(line: BillReviewLine): number | null {
 const units=line.unitsPerBillUnit===undefined&&!needsBillUnitMapping(line.printedUnit)?1:line.unitsPerBillUnit;
 if(!Number.isSafeInteger(line.quantity)||Number(line.quantity)<1||!Number.isSafeInteger(units)||Number(units)<1)return null;
 const quantity=Number(line.quantity)*Number(units);
 return quantity<=100000?quantity:null;
}
function invoiceLinePaise(line: BillReviewLine): number | null {
 if(line.landedLineTotal!==undefined)return isMoney(line.landedLineTotal)?Math.round(line.landedLineTotal*100):null;
 if(!Number.isSafeInteger(line.quantity)||Number(line.quantity)<1||Number(line.quantity)>100000||!isMoney(line.landedCost))return null;
 return Number(line.quantity)*Math.round(line.landedCost*100);
}
export function invoiceStockCost(line: BillReviewLine) {
 const quantity=invoiceStockQuantity(line), paise=invoiceLinePaise(line);
 if(quantity===null||paise===null)return null;
 const cost=Math.floor(paise/quantity),higherUnits=paise%quantity;
 return {quantity,lowerCost:cost/100,higherCost:(cost+Number(higherUnits>0))/100,higherUnits};
}
export function combineRestockLines(lines: BillReviewLine[], selected: BillReviewLine) {
 if (!selected.existingId || selected.serialized || serializedCategory(selected.category)) return null;
 const matches=lines.filter(line=>line.existingId===selected.existingId);
 const selectedCost=invoiceStockCost(selected);
 if(matches.length<2||new Set(matches.map(line=>line.id)).size!==matches.length||!selectedCost||selectedCost.higherUnits>0)return null;
 for(const line of matches){
  const cost=invoiceStockCost(line);
  if(line.serialized||line.name!==selected.name||line.brand!==selected.brand||line.category!==selected.category||
    line.sellingPrice!==selected.sellingPrice||line.printedUnit!==selected.printedUnit||line.unitsPerBillUnit!==selected.unitsPerBillUnit||
    !cost||cost.higherUnits>0||cost.lowerCost!==selectedCost.lowerCost)return null;
 }
 const quantity=matches.reduce((sum,line)=>sum+Number(line.quantity),0);
 const total=matches.reduce((sum,line)=>sum+invoiceLinePaise(line)!,0)/100;
 const printedLineAmount=matches.every(line=>isMoney(line.printedLineAmount))
  ? matches.reduce((sum,line)=>sum+Math.round(Number(line.printedLineAmount)*100),0)/100 : undefined;
 const combined:BillReviewLine={...selected,quantity,landedCost:null,landedLineTotal:total,printedLineAmount,
  printedRate:matches.every(line=>line.printedRate===selected.printedRate)?selected.printedRate:null,
  printedDiscountPercent:matches.every(line=>line.printedDiscountPercent===selected.printedDiscountPercent)?selected.printedDiscountPercent:undefined,
  gstPercent:matches.every(line=>line.gstPercent===selected.gstPercent)?selected.gstPercent:null,verified:false};
 if(!invoiceStockCost(combined))return null;
 return {combined,count:matches.length,lines:lines.flatMap(line=>line.id===selected.id?[combined]:line.existingId===selected.existingId?[]:[line])};
}
type CatalogLine={id:string;name:string;brand:string;category:string;sellingPrice:number;isMobilePhone?:boolean;reviewStatus?:string};
export function matchPurchaseCatalog(lines:BillReviewLine[],catalog:readonly CatalogLine[]){
 const byName=new Map<string,CatalogLine[]>();
 for(const item of catalog){
  const key=productKey(item.name);
  const matches=byName.get(key);
  if(matches)matches.push(item);else byName.set(key,[item]);
 }
 return lines.map(line=>{
  const matches=(byName.get(productKey(line.name))??[]).filter(item=>!line.brand||productKey(item.brand)===productKey(line.brand));
  const item=matches.length===1?matches[0]:null;
  if(!item||line.serialized||serializedCategory(item.category)||item.isMobilePhone||item.reviewStatus==="pending_review")return line;
  return {...line,existingId:item.id,name:item.name,brand:item.brand,category:item.category,sellingPrice:item.sellingPrice,photo:"",photoVerified:false,verified:false};
 });
}
export function invoiceLineMissingFields(line:BillReviewLine){
 const fields:string[]=[];
 if(!line.name.trim())fields.push("Product name");
 if(!Number.isSafeInteger(line.quantity)||Number(line.quantity)<=0)fields.push("Quantity");
 if(invoiceLinePaise(line)===null)fields.push("Purchase cost");
 if(needsBillUnitMapping(line.printedUnit)&&invoiceStockQuantity(line)===null)fields.push("Units per billed unit");
 if(!isMoney(line.sellingPrice)||line.sellingPrice<=0)fields.push("Selling price");
 if(!line.existingId&&line.photoRequired&&!isSafeProductPhoto(line.photo))fields.push("Product photo");
 if(line.photo&&!line.photoVerified)fields.push("Photo verification");
 return fields;
}
// Prefill only when the printed amounts reconcile to the whole bill.
export function reconcilePrintedLineTotals(draft:BillReviewPayload):number[]|null {
  if(!isMoney(draft.billTotal)||!draft.lines.length)return null;
  let fullTotal=0;
  const costs:number[]=[];
  for(const line of draft.lines){
    const count=line.quantity;
    if(!Number.isSafeInteger(count)||!count||count<1||count>100000||!isMoney(line.printedRate))return null;
    const beforeDiscount=Math.round(line.printedRate*100)*count;
    const discount=line.printedDiscountPercent??0;
    if(!Number.isFinite(discount)||discount<0||discount>100)return null;
    const expected=Math.round(beforeDiscount*(100-discount)/100);
    const amount=isMoney(line.printedLineAmount)?Math.round(line.printedLineAmount*100):null;
    if(amount!==null&&amount!==expected||discount>0&&amount===null)return null;
    fullTotal+=expected;
    costs.push(expected/100);
  }
  return Number.isSafeInteger(fullTotal)&&fullTotal===Math.round(draft.billTotal*100)?costs:null;
}
export function reviewTotal(p:BillReviewPayload){return p.lines.reduce((sum,l)=>sum+(invoiceLinePaise(l)??0),0)/100;}
export function billReviewIssues(p:BillReviewPayload):string[]{
 const issues:string[]=[];
 if(!p.supplier.trim()||p.supplier.length>200)issues.push("Enter verified supplier.");
 if(!p.invoiceRef.trim()||p.invoiceRef.length>100)issues.push("Enter verified invoice number.");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(p.invoiceDate)||!Number.isFinite(Date.parse(p.invoiceDate))||new Date(p.invoiceDate).toISOString().slice(0,10)!==p.invoiceDate)issues.push("Verify invoice date.");
 if(!BILL_PAYMENTS.includes(p.payment as BillPayment))issues.push("Select payment status.");
 if(typeof p.billTotal!=="number"||!Number.isFinite(p.billTotal)||p.billTotal<0||p.billTotal>1000000000||Math.abs(p.billTotal*100-Math.round(p.billTotal*100))>0.00001)issues.push("Enter verified bill total.");
 if(!p.lines.length||p.lines.length>100)issues.push("Add 1–100 lines.");
 const seen=new Set<string>();
 p.lines.forEach((l,i)=>{const prefix="Line "+(i+1)+": ";
  if(!l.name.trim()||!l.category.trim()||l.name.length>200||l.category.length>100||l.brand.length>100)issues.push(prefix+"verify product identity.");
  if(l.serialized||serializedCategory(l.category))issues.push(prefix+"use Mobile & IMEI registration for serial-tracked stock.");
  const cost=invoiceStockCost(l);
  if(invoiceStockQuantity(l)===null)issues.push(prefix+"check quantity and the number of stock units per billed unit.");
  if(invoiceLinePaise(l)===null)issues.push(prefix+"enter verified landed cost.");
  if(l.existingId){if(seen.has(l.existingId))issues.push(prefix+"combine duplicate existing product lines.");seen.add(l.existingId);}
  else if(!isMoney(l.sellingPrice)||l.sellingPrice<=0||(cost!==null&&l.sellingPrice<cost.higherCost)||l.confidentialPrice!==null&&(!isMoney(l.confidentialPrice)||l.confidentialPrice>l.sellingPrice||cost!==null&&l.confidentialPrice<cost.higherCost)||l.mrp!==null&&(!isMoney(l.mrp)||l.mrp<l.sellingPrice))issues.push(prefix+"verify selling/confidential/MRP prices.");
  if(!l.existingId&&l.photoRequired&&!isSafeProductPhoto(l.photo))issues.push(prefix+"attach a product photo.");
  else if(l.photo&&(!l.photoVerified||!isSafeProductPhoto(l.photo)))issues.push(prefix+"verify cropped product photo or remove it.");
  if(!l.verified)issues.push(prefix+"needs verification.");
 });
 if(typeof p.billTotal==="number"&&Math.round(reviewTotal(p)*100)!==Math.round(p.billTotal*100))issues.push("Verified landed line total must match the bill total.");
 if(!p.reviewed)issues.push("Confirm the complete invoice review.");
 return issues;
}
export function isSafeProductPhoto(s:string){return s.length<=100000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(s);}
export async function readBillOriginal(file:Blob){
 if(file.size<1||file.size>purchaseFileLimit)throw Error("Choose a JPEG, PNG, WebP or PDF up to 4 MB.");
 const bytes=await file.arrayBuffer();
 const mime=purchaseDocumentMime(new Uint8Array(bytes));
 if(!mime)throw Error("The file does not contain a supported invoice image or PDF.");
 if(!crypto.subtle)throw Error("Secure file fingerprint unavailable.");
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
 const data=await new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result));
  reader.onerror=()=>reject(Error("Invoice could not be read."));
  reader.readAsDataURL(new Blob([bytes],{type:mime}));
 });
 return {hash,data,mime};
}
export async function readInvoiceImage(file:File){
 const document=await readBillOriginal(file);
 if(!document.mime.startsWith("image/"))throw Error("Choose a JPEG, PNG or WebP product photo.");
 return document;
}
export async function cropProductImage(source:string,box?:PhotoBox):Promise<string>{
 const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error("Image could not be decoded"));img.src=source;});
 const b=box?normalizePhotoBox(box):{x:0,y:0,width:1,height:1};if(!b)throw Error("Choose a tighter crop around the product only.");
 const sw=image.naturalWidth*b.width,sh=image.naturalHeight*b.height;if(sw<8||sh<8)throw Error("Product photo is too small.");
 const factor=Math.min(1,400/Math.max(sw,sh)),canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(sw*factor));canvas.height=Math.max(1,Math.round(sh*factor));const ctx=canvas.getContext("2d");if(!ctx)throw Error("Image processing unavailable.");
 ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,image.naturalWidth*b.x,image.naturalHeight*b.y,sw,sh,0,0,canvas.width,canvas.height);
 for(const quality of [0.82,0.7,0.55,0.4,0.25]){const photo=canvas.toDataURL("image/jpeg",quality);if(isSafeProductPhoto(photo))return photo;}throw Error("Product crop too large.");
}

// Mirror common posting checks up front. The RPC still locks and rechecks
// authoritative stock and duplicate supplier references before committing.
export function purchasePreflight(p:BillReviewPayload,today:string,products:readonly {
 id:string;name:string;brand:string;category:string;sellingPrice:number;isMobilePhone?:boolean;reviewStatus?:string
}[],history:readonly {supplier?:string;invoiceRef?:string}[]){
 const issues=billReviewIssues(p);
 const normalize=(s?:string)=>(s||"").trim().toLowerCase();
 if(p.invoiceDate>today)issues.push("Invoice date cannot be in the future.");
 if(p.supplier.trim()&&p.invoiceRef.trim()&&history.some(x=>normalize(x.supplier)===normalize(p.supplier)&&normalize(x.invoiceRef)===normalize(p.invoiceRef)))issues.push("This supplier and invoice number already appear in purchases. Check the original entry.");
 const ids=new Set<string>(),newModels=new Map<string,Set<string>>();
 const byId=new Map(products.map(x=>[x.id,x]));
 const existing=new Map<string,Set<string>>();
 for(const x of products){
  const key=normalize(x.name);
  if(!existing.has(key))existing.set(key,new Set());
  existing.get(key)!.add(normalize(x.brand));
 }
 p.lines.forEach((l,i)=>{
  const label="Line "+(i+1)+": ";
  if(!l.id?.trim()||ids.has(l.id))issues.push(label+"missing or repeated draft line ID.");
  ids.add(l.id);
  if(l.existingId){
   const x=byId.get(l.existingId);
   if(!x||x.isMobilePhone||serializedCategory(x.category)||x.reviewStatus==="pending_review")issues.push(label+"select a current non-serialized live product.");
   else if(x.name!==l.name||x.brand!==l.brand||x.category!==l.category||x.sellingPrice!==l.sellingPrice)issues.push(label+"catalog changed. Select the stock destination again and verify.");
   else if(!isMoney(x.sellingPrice)||x.sellingPrice<=0||x.sellingPrice<(invoiceStockCost(l)?.higherCost??0))issues.push(label+"catalog selling price must cover landed cost.");
  }else if(l.name.trim()){
   const model=normalize(l.name),brand=normalize(l.brand),brands=existing.get(model);
   if(brands&&(!brand||brands.has(brand)))issues.push(label+"matching catalog product found. Check stock destination before creating a duplicate.");
   const group=newModels.get(model)||new Set<string>();
   if(group.has(brand)||group.has("")||(!brand&&group.size))issues.push(label+"repeated new item. Combine quantities or clarify model and brand.");
   group.add(brand);newModels.set(model,group);
  }
 });
 return issues;
}
