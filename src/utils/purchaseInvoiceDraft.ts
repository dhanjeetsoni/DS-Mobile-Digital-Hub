export type PhotoBox={x:number;y:number;width:number;height:number};
export type DraftLine={name:string;quantity:number|null;unitPrice:number|null;gstPercent:number|null;brand?:string;category?:string;photoBox?:PhotoBox};
export type PurchaseInvoiceDraft={supplier:string;invoiceRef:string;invoiceDate:string;lines:DraftLine[];total:number|null};
const str=(x:unknown,max=200)=>typeof x==="string"?x.trim().slice(0,max):"";
const num=(x:unknown,max=100000000)=>typeof x==="number"&&Number.isFinite(x)&&x>=0&&x<=max?x:null;
export function normalizePhotoBox(input:unknown):PhotoBox|undefined{if(!input||typeof input!=="object")return;const {x,y,width,height}=input as PhotoBox;if(![x,y,width,height].every(n=>typeof n==="number"&&Number.isFinite(n))||x<0||y<0||width<0.02||height<0.02||width*height>0.45||x+width>1.000001||y+height>1.000001)return;return {x,y,width,height};}
export function normalizePurchaseInvoiceDraft(input:unknown):PurchaseInvoiceDraft{
 const d=(input&&typeof input==="object"?input:{}) as Record<string,unknown>;
 const date=str(d.invoiceDate,10);
 return {supplier:str(d.supplier),invoiceRef:str(d.invoiceRef,80),invoiceDate:/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date?date:"",total:num(d.total),lines:(Array.isArray(d.lines)?d.lines:[]).slice(0,100).flatMap(x=>{if(!x||typeof x!=="object")return [];const row=x as Record<string,unknown>;const name=str(row.name);const brand=str(row.brand,100),category=str(row.category,100),photoBox=normalizePhotoBox(row.photoBox);return name?[{name,quantity:num(row.quantity,100000),unitPrice:num(row.unitPrice),gstPercent:num(row.gstPercent,100),...(brand?{brand}:{}),...(category?{category}:{}),...(photoBox?{photoBox}:{})}]:[];})};
}
export function validPurchaseAmounts(qty:number,price:number){const paise=Math.round(price*100);return Number.isSafeInteger(qty)&&qty>0&&qty<=2147483647&&Number.isFinite(price)&&price>=0&&Number.isSafeInteger(paise)&&Math.abs(price*100-paise)<0.00001&&Number.isSafeInteger(qty*paise)&&qty*paise<=100000000000;}
