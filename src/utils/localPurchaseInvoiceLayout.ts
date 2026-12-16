import {normalizePurchaseInvoiceDraft, purchaseInvoiceLineLimit, PurchaseInvoiceLineLimitError, type DraftLine, type PurchaseInvoiceDraft} from "./purchaseInvoiceDraft";

export type InvoiceWord = {text:string; left:number; right:number; top:number; height:number};
type Row = {top:number; height:number; words:InvoiceWord[]};

function invoiceRows(words: InvoiceWord[], scanned:boolean, photograph:boolean): InvoiceWord[][] {
  const rows: Row[] = [];
  for (const word of words.slice().sort((a,b) => a.top+a.height/2-b.top-b.height/2)) {
    const center = word.top + word.height/2;
    const current = rows.at(-1);
    const tolerance = current ? Math.min(current.height, word.height)*0.55 : 0;
    if (current && Math.abs(current.top-center) <= (scanned ? Math.max(photograph?0.0058:0.0105,tolerance) : tolerance)) current.words.push(word);
    else rows.push({top:center,height:word.height,words:[word]});
  }
  return rows.map(row => row.words.sort((a,b) => a.left-b.left));
}

function cells(row: InvoiceWord[]): InvoiceWord[] {
  const out: InvoiceWord[] = [];
  for (const word of row) {
    const prior = out.at(-1);
    if (prior && word.left-prior.right < Math.min(0.014, Math.max(prior.height,word.height)*0.85)) {
      prior.text += " " + word.text;
      prior.right = Math.max(prior.right,word.right);
    } else out.push({...word});
  }
  return out;
}

const plain = (s:string) => s.normalize("NFKC").trim().replace(/[\u200b-\u200f\u202a-\u202e]/g, "");
const label = (s:string) => plain(s).toLowerCase().replace(/[.:#]/g, "").replace(/\s+/g, " ");
const desc = /^(?:item(?: name| description| details)?|description(?: of goo(?:ds)?)?|product(?: name| description)?|particulars|goods\/services)$/;
const unitPattern = /^(pcs?|pieces?|nos?|units?|sets?|doz(?:en)?|packets?|packs?|boxes?|pairs?|rolls?|kg|g|m|l)$/i;
const qty = /^(?:qty|quantity)(?: \(?(?:pcs|nos|units)\)?)?$/;
const rate = /^(?:rate|unit (?:price|rate|cost)|price\s*\/\s*unit|price per unit)(?: \(?(?:₹|inr|rs)\)?)?$/;
const totalLabel = /^(?:grand total|total due|invoice total|invoice value|amount (?:due|payable)|net (?:amount|payable)|total)\b(?:\s*\(?(?:inr|₹|rs\.?|rounded)\)?)?(?:\s*[:=]\s*|\s+)?/i;

function printedNumber(value:string, ocrCurrency=false): number | null {
  let clean = plain(value).replace(/^[|\[\]{}]+|[|\[\]{}]+$/g,"").trim().replace(/^(?:₹|INR\b|Rs\.?\s*)\s*/i, "");
  // OCR sometimes reads the printed rupee sign as a nonnumeric glyph. Only
  // accept that correction for two-place money on an Indian invoice.
  if (ocrCurrency && /\.\d{2}$/.test(clean)) clean=clean.replace(/^[=¥€$%"“]\s*(?=\d)/," ").trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(clean)) return null;
  const number = Number(clean.replace(/,/g, ""));
  return number <= 100_000_000 ? number : null;
}

function dateFrom(value:string): string {
  const numeric = value.match(/\b(?:(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})|(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}))\b/);
  if (numeric) {
    const [,isoYear,isoMonth,isoDay,day,month,year] = numeric;
    return `${isoYear||year}-${(isoMonth||month).padStart(2,"0")}-${(isoDay||day).padStart(2,"0")}`;
  }
  const written = value.match(/\b(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{4}|\d{2})\b/);
  if (!written) return "";
  const month = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(written[2].slice(0,3).toLowerCase())+1;
  const year=written[3].length===2?"20"+written[3]:written[3];
  return month ? `${year}-${String(month).padStart(2,"0")}-${written[1].padStart(2,"0")}` : "";
}

type Header = {description:InvoiceWord; quantity:InvoiceWord; rate:InvoiceWord; amount?:InvoiceWord; discount?:InvoiceWord};
function tableHeader(columns: InvoiceWord[], scanned:boolean): Header | null {
  const description=columns.find(c=>desc.test(label(c.text))||(scanned&&/^des[a-z]{2,10}\s+of(?:\s+goo[a-z]*)?$/i.test(label(c.text))));
  const quantity=columns.find(c=>qty.test(label(c.text)));
  // Some invoices put an empty tax-inclusive Rate before the actual Rate.
  const unitRate=columns.filter(c=>rate.test(label(c.text))&&c.left>(quantity?.left??1)).at(-1);
  if(!quantity||!unitRate||description&&description.left>=quantity.left)return null;
  const probableTable=scanned&&columns.some(c=>/\b(?:amount|per|disc)\b/i.test(c.text)&&c.left>unitRate.left);
  if(!description&&!probableTable)return null;
  const itemColumn=description??{left:0.08,right:quantity.left-0.03,top:quantity.top,height:quantity.height,text:""};
  const afterRate=columns.filter(c=>c.left>unitRate.left);
  return {
    description:itemColumn,quantity,rate:unitRate,
    amount:afterRate.find(c=>/^(?:amount|line total|total amount|taxable value)$/.test(label(c.text))),
    discount:afterRate.find(c=>/^(?:disc(?:ount)?\s*%?)$/.test(label(c.text))),
  };
}

function itemFrom(words:InvoiceWord[],columns:InvoiceWord[],header:Header,scanned:boolean,ocrCurrency:boolean):DraftLine|null {
  const candidates = [...words,...columns].flatMap(c=>{
    const numberText=c.text.replace(/^[|“"\[\]{}+—–_-]+|[|”"!\[\]{}]+$/g,"").replace(/\s*%$/,"").trim().replace(/^(\d[\d,]*)[,.]?\s+(\d{2})$/,"$1.$2");
    const suffix=numberText.match(/(?:^|[^a-z])([0-9]{1,5})\s*(pcs|set|doz|packet)$/i);
    if(suffix)return [{...c,value:Number(suffix[1]),unit:suffix[2].toUpperCase(),percent:false}];
    const tokens=numberText.match(/^(\d[\d,.]*)(?:\s*([A-Za-z]+))?$/);
    if(tokens?.[2]&&!unitPattern.test(tokens[2]))return [];
    const value=printedNumber(tokens?.[1]??numberText,ocrCurrency);
    return value===null?[]:[{...c,value,unit:tokens?.[2]?.toUpperCase(),percent:c.text.endsWith("%")}];
  });
  const nearest=(column:InvoiceWord|undefined,tolerance=0.043)=>column&&candidates.reduce<typeof candidates[number]|undefined>((best,candidate)=>{
    const distance=(part:InvoiceWord)=>Math.min(Math.abs(part.right-column.right),Math.abs(part.left-column.left));
    const delta=distance(candidate);
    return delta<tolerance&&(!best||delta<distance(best)||delta===distance(best)&&candidate.unit)?candidate:best;
  },undefined);
  const qty=nearest(header.quantity),unitRate=nearest(header.rate),amount=nearest(header.amount,0.081),discount=nearest(header.discount,0.035);
  if(!qty&&!unitRate&&!amount)return null;
  let name=words.filter(c=>c.left>=header.description.left-(scanned?0.11:0.027)&&c.left<header.quantity.left-0.035)
    .filter(c=>!/^[^\p{L}\p{N}]+$/u.test(c.text)&&!(c.right<header.description.left-0.06&&/^\d{1,2}$/.test(c.text))&&!(c.text.startsWith("—")&&/\d+\s*(?:pcs|set|doz|packet)$/i.test(c.text)))
    .map(c=>c.text).join(" ").replace(/^[^\p{L}\p{N}]+|[|_\-–—]+$/gu,"").replace(/\s+(?:[|_—-]+\s*)+$/u,"").trim();
  if(!name)name=columns.find(c=>c.left>=header.description.left-0.027&&c.left<header.quantity.left-0.035)?.text.trim()||"";
  if(!/\p{L}{2}/u.test(name))return null;
  const separate=(a:InvoiceWord|undefined,b:InvoiceWord|undefined)=>!a||!b||Math.abs(a.left-b.left)>0.02;
  const count=qty&&!qty.percent&&separate(qty,unitRate)&&separate(qty,amount)&&qty.value>0&&Number.isInteger(qty.value)?qty.value:null;
  const unit=qty?.unit||words.find(c=>qty&&c.left>=qty.right-0.005&&c.left<=qty.right+0.035&&unitPattern.test(c.text))?.text.toUpperCase();
  const lineAmount=amount&&!amount.percent&&separate(amount,unitRate)&&separate(amount,qty)?amount.value:undefined;
  const discountPercent=discount&&discount.value<=100&&separate(discount,qty)&&separate(discount,unitRate)&&separate(discount,amount)?discount.value:undefined;
  const consistent=count!==null&&unitRate&&lineAmount!==undefined&&Math.abs(count*unitRate.value*(100-(discountPercent??0))/100-lineAmount)<=0.02;
  const unitPrice=unitRate&&!unitRate.percent&&separate(unitRate,qty)&&separate(unitRate,amount)&&(!scanned||consistent)?unitRate.value:null;
  return {name,quantity:count,unitPrice,gstPercent:null,unit,lineAmount,discountPercent};
}

export function parseLocalPurchaseInvoice(pages:{words:InvoiceWord[];scanned:boolean;photograph?:boolean}[], onPhotoLine?:(line:DraftLine,verticalPosition:number)=>void):PurchaseInvoiceDraft {
  let supplier="", invoiceRef="", invoiceDate="", total:number|null=null, totalRank=0;
  const lines:DraftLine[]=[];
  for (const {words,scanned,photograph=false} of pages) {
    let header:Header|null=null;
    const rows=invoiceRows(words,scanned,photograph);
    const printed=words.map(w=>w.text).join(" ");
    const ocrCurrency=scanned && /₹|\b(?:GSTIN|[CSIU]?GST|INR|paisa|India)\b/i.test(printed) && !/\b(?:USD|EUR|JPY|GBP|CNY)\b/i.test(printed);
    for (const [index,row] of rows.entries()) {
      const columns=cells(row), text=columns.map(c=>c.text).join(" ");
      const first=columns[0]?.text||"";
      const named=first.match(/^(?:supplier|seller|sold by|issued by|billed by)\s*[:\-]\s*(.+)$/i);
      if (named) supplier ||= named[1];
      if (!supplier && index<2 && columns[0]?.left<0.5 && /^[A-Z][\p{L}\p{N} &.'-]{3,100}$/u.test(first) &&
          !/\b(?:invoice|specimen|page|date|receipt|statement|due|buyer|bill to|ship to)\b/i.test(first)) supplier=first;
      if (!invoiceRef && index<20) {
        for (const [column,c] of columns.entries()) {
          const ref=c.text.match(/^(?:invoice|bill)\s*(?:number|no\.?|reference|ref\.?|#)(?:\s*[:#-]\s*|\s+|$)(.*)$/i);
          if (!ref) continue;
          const value=ref[1].trim() || columns[column+1]?.text || "";
          if (/^(?=[A-Z0-9/.-]*\d)[A-Z0-9][A-Z0-9/.-]{1,78}$/i.test(value)) {invoiceRef=value;break;}
        }
      }
      const printedDate=text.match(/\b(?:(?:invoice|bill)\s+date|dated|daled)\s*[:\-]?\s*(.*)$/i);
      if (!invoiceDate && printedDate) invoiceDate=dateFrom(printedDate[1]);

      const nextRow=rows[index+1];
      const headSpansRows=photograph&&nextRow?.length&&Math.abs(nextRow[0].top-row[0].top)<0.022&&columns.some(c=>qty.test(label(c.text)));
      const detected=(headSpansRows?tableHeader([...columns,...cells(nextRow)],true):null)||tableHeader(columns,scanned);
      if(detected){header=detected;continue;}
      const lastIndex=columns.findIndex(c=>totalLabel.test(c.text) && !/^total\s+(?:gst|tax|quantity|qty|items)\b/i.test(c.text));
      if (lastIndex>=0) {
        const name=columns[lastIndex].text;
        const rank=/^total\b(?!\s+due)/i.test(name)?1:2;
        const value=printedNumber(name.replace(totalLabel,""),ocrCurrency) ?? printedNumber(columns[lastIndex+1]?.text||"",ocrCurrency) ??
          (lastIndex===0 ? printedNumber(columns.at(-1)?.text||"",ocrCurrency):null);
        if (value!==null && rank>=totalRank) {total=value;totalRank=rank;}
        header=null;
        continue;
      }
      if (/^(?:sub\s*total|taxable value|(?:[csiu]gst|gst at)\b)/i.test(first)) { header=null;continue; }
      const line=header&&itemFrom(row,columns,header,scanned,ocrCurrency);
      if (line) {
        if (lines.length >= purchaseInvoiceLineLimit) throw new PurchaseInvoiceLineLimitError();
        lines.push(line);
        if (photograph && onPhotoLine) {
          const centers = row.map(word=>word.top+word.height/2).sort((a,b)=>a-b);
          onPhotoLine(line,centers[Math.floor(centers.length/2)]);
        }
      }
    }
  }
  return normalizePurchaseInvoiceDraft({supplier,invoiceRef,invoiceDate,total,lines});
}

export function parseDetailPhotoPasses(block: InvoiceWord[], sparse: InvoiceWord[]): PurchaseInvoiceDraft {
  // Both reads use the same crop. Compare the same physical row before using
  // a more complete candidate. Keep the quantities and rates from one read.
  const rows: { line: DraftLine; y: number }[] = [];
  const primary = parseLocalPurchaseInvoice([{words:block,scanned:true,photograph:true}], (line,y)=>rows.push({line,y}));
  const originalRows = [...rows];
  const alternate = parseLocalPurchaseInvoice([{words:sparse,scanned:true,photograph:true}], (line,y)=>{
    const closest=originalRows.reduce<typeof rows[number]|undefined>((selected,row)=>{
      const distance=Math.abs(row.y-y);
      return distance<0.007&&(!selected||distance<Math.abs(selected.y-y))?row:selected;
    },undefined);
    if(!closest){ rows.push({line,y}); return; }
    const complete=(l:DraftLine)=>l.quantity!==null&&l.unitPrice!==null;
    if(complete(line)&&!complete(closest.line))closest.line=line;
  });
  return normalizePurchaseInvoiceDraft({
    supplier:primary.supplier||alternate.supplier,invoiceRef:primary.invoiceRef||alternate.invoiceRef,
    invoiceDate:primary.invoiceDate||alternate.invoiceDate,total:primary.total??alternate.total,
    lines:rows.sort((a,b)=>a.y-b.y).map(row=>row.line),
  });
}
