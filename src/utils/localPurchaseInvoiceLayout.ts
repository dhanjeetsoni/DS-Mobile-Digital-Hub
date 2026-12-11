import {normalizePurchaseInvoiceDraft, type DraftLine, type PurchaseInvoiceDraft} from "./purchaseInvoiceDraft";

export type InvoiceWord = {text:string; left:number; right:number; top:number; height:number};
type Row = {top:number; height:number; words:InvoiceWord[]};

function invoiceRows(words: InvoiceWord[], scanned:boolean): InvoiceWord[][] {
  const rows: Row[] = [];
  for (const word of words.slice().sort((a,b) => a.top+a.height/2-b.top-b.height/2)) {
    const center = word.top + word.height/2;
    const current = rows.at(-1);
    const tolerance = current ? Math.min(current.height, word.height)*0.55 : 0;
    if (current && Math.abs(current.top-center) <= (scanned ? Math.max(0.0105,tolerance) : tolerance)) current.words.push(word);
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
const desc = /^(?:item(?: name| description| details)?|description(?: of goods)?|product(?: name| description)?|particulars|goods\/services)$/;
const qty = /^(?:qty|quantity)(?: \(?(?:pcs|nos|units)\)?)?$/;
const rate = /^(?:rate|unit (?:price|rate|cost)|price\s*\/\s*unit|price per unit)(?: \(?(?:₹|inr|rs)\)?)?$/;
const totalLabel = /^(?:grand total|total due|invoice total|invoice value|amount (?:due|payable)|net (?:amount|payable)|total)\b(?:\s*\(?(?:inr|₹|rs\.?|rounded)\)?)?(?:\s*[:=]\s*|\s+)?/i;

function printedNumber(value:string, ocrCurrency=false): number | null {
  let clean = plain(value).replace(/^(?:₹|INR\b|Rs\.?\s*)\s*/i, "");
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
  const written = value.match(/\b(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s,-]+(\d{4})\b/);
  if (!written) return "";
  const month = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(written[2].slice(0,3).toLowerCase())+1;
  return month ? `${written[3]}-${String(month).padStart(2,"0")}-${written[1].padStart(2,"0")}` : "";
}

type Header = {description:InvoiceWord; quantity:InvoiceWord; rate:InvoiceWord; amount?:InvoiceWord; next:number};
function tableHeader(columns: InvoiceWord[]): Header | null {
  const description=columns.find(c => desc.test(label(c.text)));
  const quantity=columns.find(c => qty.test(label(c.text)));
  const unitRate=columns.find(c => rate.test(label(c.text)));
  if (!description || !quantity || !unitRate || description.left >= quantity.left || quantity.left >= unitRate.left) return null;
  const next=columns[columns.indexOf(description)+1].left;
  return {description,quantity,rate:unitRate,next,amount:columns.find(c=>c.left>unitRate.left&&/^(?:amount|line total|total amount|taxable value)$/.test(label(c.text)))};
}

function itemFrom(columns:InvoiceWord[], header:Header, scanned:boolean, ocrCurrency:boolean):DraftLine | null {
  const candidates = columns.flatMap(c=>{
    const value=printedNumber(c.text.replace(/\s+(?:pcs|nos|pieces|units?)\.?$/i,""),ocrCurrency);
    return value===null ? [] : [{...c,value}];
  });
  const nearest = (column:InvoiceWord) => candidates.reduce<typeof candidates[number] | undefined>((best,current) => {
    const delta = Math.min(Math.abs(current.right-column.right),Math.abs(current.left-column.left));
    const bestDelta = best ? Math.min(Math.abs(best.right-column.right),Math.abs(best.left-column.left)) : Infinity;
    return delta < bestDelta && delta < 0.035 ? current : best;
  },undefined);
  const quantity=nearest(header.quantity), unit=nearest(header.rate), amount=header.amount&&nearest(header.amount);
  if (!quantity && !unit && !amount) return null;
  const name=columns.filter(c=>c.left>=header.description.left-0.021 && c.left<header.next-0.016).map(c=>c.text).join(" ").trim();
  if (!/[\p{L}]/u.test(name)) return null;
  const count=quantity && quantity!==unit && quantity!==amount && quantity.value>0 && Number.isInteger(quantity.value) ? quantity.value : null;
  const checkedRate=!scanned || (count!==null && unit && amount && unit!==amount && Math.abs(count*unit.value-amount.value)<=0.02);
  return {name,quantity:count,unitPrice:checkedRate?unit?.value??null:null,gstPercent:null};
}

export function parseLocalPurchaseInvoice(pages:{words:InvoiceWord[];scanned:boolean}[]):PurchaseInvoiceDraft {
  let supplier="", invoiceRef="", invoiceDate="", total:number|null=null, totalRank=0;
  const lines:DraftLine[]=[];
  for (const {words,scanned} of pages) {
    let header:Header|null=null;
    const rows=invoiceRows(words,scanned);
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
      const printedDate=text.match(/\b(?:invoice|bill)\s*date\s*[:\-]?\s*(.*)$/i);
      if (!invoiceDate && printedDate) invoiceDate=dateFrom(printedDate[1]);

      const detected=tableHeader(columns);
      if (detected) { header=detected;continue; }
      const lastIndex=columns.findIndex(c=>totalLabel.test(c.text) && !/^total\s+(?:gst|tax|quantity|qty|items)\b/i.test(c.text));
      if (lastIndex>=0) {
        const name=columns[lastIndex].text;
        const rank=/^total\b(?!\s+due)/i.test(name)?1:2;
        const value=printedNumber(name.replace(totalLabel,""),ocrCurrency) ?? printedNumber(columns[lastIndex+1]?.text||"",ocrCurrency);
        if (value!==null && rank>=totalRank) {total=value;totalRank=rank;}
        header=null;
        continue;
      }
      if (/^(?:sub\s*total|taxable value|(?:[csiu]gst|gst at)\b)/i.test(first)) { header=null;continue; }
      if (lines.length>=100) continue;
      const line=header&&itemFrom(columns,header,scanned,ocrCurrency);
      if (line) lines.push(line);
    }
  }
  return normalizePurchaseInvoiceDraft({supplier,invoiceRef,invoiceDate,total,lines});
}
