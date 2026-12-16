import type {Sale} from "../types";
import {round2} from "./indianCurrency";
type Credit={reference:string;date:string;amount:number};
const key=(v:string)=>v.trim().toUpperCase();
// Supports quoted CSV fields without treating embedded commas as delimiters.
function splitCreditLine(line:string):string[]|null{
 const cells:string[]=[];let field="",quoted=false,closed=false;
 for(let i=0;i<line.length;i++){
  const c=line[i];
  if(quoted){if(c==='"'){if(line[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;continue;}
  if(c===","){cells.push(field.trim());field="";closed=false;continue;}
  if(closed){if(!/\s/.test(c))return null;continue;}
  if(c==='"'){if(field.trim())return null;field="";quoted=true;continue;}
  field+=c;
 }
 if(quoted)return null;cells.push(field.trim());return cells;
}
export function parseBankCredits(input:string):{credits:Credit[];issues:string[]}{
 const credits:Credit[]=[],issues:string[]=[];
 if(input.length>500000)return {credits,issues:["Statement exceeds 500 KB; split it into smaller batches."]};
 const lines=input.replace(/^\uFEFF/,"").trim().split(/\r?\n/);
 if(!input.trim())return {credits,issues:[]};
 if(splitCreditLine(lines[0])?.map(x=>x.toLowerCase()).join(",")!=="reference,date,credit")return {credits,issues:["Use header reference,date,credit (ISO date, plain decimal credit)."]};
 if(lines.length>5001)return {credits,issues:["Use at most 5,000 statement lines."]};
 for(let i=1;i<lines.length;i++){
  if(!lines[i].trim())continue;
  const cells=splitCreditLine(lines[i])||[];
  const [reference,date,rawAmount]=cells;
  const amount=rawAmount&&/^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d{1,2})?$/.test(rawAmount)?rawAmount.replace(/,/g,""):rawAmount;
  if(cells.length!==3||!reference||reference.length>120||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!/^\d+(\.\d{1,2})?$/.test(amount)||!Number.isSafeInteger(Math.round(Number(amount)*100))||Number(amount)<=0){issues.push("Line "+(i+1)+": invalid reference, ISO date or credit.");continue;}
  credits.push({reference,date,amount:Number(amount)});
 }
 return {credits,issues};
}
export function reconcileBankCredits(sales:Sale[],credits:Credit[]){
 const expected=sales.filter(s=>s.status!=="Cancelled"&&s.isFinance&&s.financeDetails?.payoutStatus==="Settled in Bank");
 const groups=new Map<string,Credit[]>();for(const c of credits){const k=key(c.reference);groups.set(k,[...(groups.get(k)||[]),c]);}
 const invoices=new Map<string,Sale[]>();for(const s of expected){const k=key(s.financeDetails?.utrRef||"");invoices.set(k,[...(invoices.get(k)||[]),s]);}
 const matchedBatches=new Set<string>();
 for (const [reference, batch] of invoices) {
  const creditsForBatch=groups.get(reference);
  if(!reference||batch.length<2||creditsForBatch?.length!==1||new Set(batch.map(s=>s.invoiceNo)).size!==batch.length)continue;
  const credit=creditsForBatch[0];
  const amounts=batch.map(s=>s.financeDetails?.netBankReceivable);
  if(batch.some(s=>!s.invoiceNo||s.financeDetails?.settlementDate!==credit.date)||amounts.some(n=>!Number.isFinite(n)||Number(n)<=0))continue;
  const total=amounts.reduce<number>((sum,n)=>sum+Math.round(Number(n)*100),0);
  if(Number.isSafeInteger(total)&&total===Math.round(credit.amount*100))matchedBatches.add(reference);
 }
 const matched=new Set<string>();
 const rows=expected.map(s=>{
  const f=s.financeDetails!,k=key(f.utrRef||""),credits=groups.get(k)||[];
  let status:string;
  if(!k||!Number.isFinite(f.netBankReceivable)||f.netBankReceivable<=0||!f.settlementDate)status="Missing settlement evidence";
  else if(matchedBatches.has(k)){status="Matched in batch";matched.add(k);}
  else if((invoices.get(k)?.length||0)>1||credits.length>1)status="Duplicate / batch reference — review";
  else if(!credits.length)status="Not found in imported statement";
  else if(round2(credits[0].amount)!==round2(f.netBankReceivable))status="Amount mismatch";
  else if(credits[0].date!==f.settlementDate)status="Date mismatch";
  else{status="Matched";matched.add(k);}
  const credited=matchedBatches.has(k)?f.netBankReceivable:credits.length===1?credits[0].amount:null;
  return {invoice:s.invoiceNo,reference:f.utrRef||"",expected:f.netBankReceivable,credited,status};
 });
 return {rows,unmatched:credits.filter(c=>!matched.has(key(c.reference))),matched:rows.filter(r=>r.status==="Matched"||r.status==="Matched in batch").length};
}
