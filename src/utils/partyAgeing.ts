import {openKhataInvoices} from "./khataAllocation";
import type {Database} from "../types";
import {validMoney} from "./counterValidation";
import {validDay} from "./businessPeriod";
type Charge={id:string;date:string;amount:number};
const keys=["0-30","31-60","61-90","91+","Unallocated"] as const;
type Buckets=Record<typeof keys[number],number>;
const blank=():Buckets=>({"0-30":0,"31-60":0,"61-90":0,"91+":0,Unallocated:0});
export function estimateOutstandingAge(balance:number,charges:Charge[],today:string){
 if(!validDay(today))throw Error("Invalid date");
 const buckets=blank(),issues:string[]=[];
 if(!validMoney(balance))return {buckets,issues:["Invalid recorded balance"],oldest:"",balance:0};
 const seen=new Set<string>(),eligible:Charge[]=[];
 for(const c of charges){
  if(!c.id||seen.has(c.id)||!validDay(c.date)||c.date>today||!validMoney(c.amount)){issues.push("Duplicate, future or invalid charge record");continue;}
  seen.add(c.id);if(c.amount>0)eligible.push(c);
 }
 let left=Math.round(balance*100),oldest="";
 // Hypothetical oldest-first collection, not actual invoice allocation.
 for(const c of eligible.sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id))){
  if(left===0)break;
  const value=Math.min(left,Math.round(c.amount*100)),days=Math.floor((Date.parse(today)-Date.parse(c.date))/86400000);
  const key=days<=30?"0-30":days<=60?"31-60":days<=90?"61-90":"91+";
  buckets[key]+=value;left-=value;oldest=c.date;
 }
 buckets.Unallocated=left;if(left)issues.push("Balance exceeds usable charge history");
 for(const k of keys)buckets[k]/=100;
 return {buckets,issues,oldest,balance};
}
export function partyAgeing(db:Pick<Database,"customers"|"suppliers"|"sales"|"purchases">,today:string,kind:"customer"|"supplier"){
 const charges=new Map<string,Charge[]>();let unlinked=0;
 const parties=kind==="customer"?db.customers||[]:db.suppliers||[];
 const ids=new Set(parties.map(p=>p.id));
 const add=(id:string|undefined|null,c:Charge)=>{if(!id||!ids.has(id)){unlinked++;return;}const list=charges.get(id)||[];list.push(c);charges.set(id,list);};
 if(kind==="customer"){
  for(const s of db.sales||[])if(s.status!=="Cancelled"&&!s.isFinance&&s.dueAmount>0&&(!s.customerId||!ids.has(s.customerId)))unlinked++;
  const invoices=new Map<string,Database["sales"]>();
  for(const s of db.sales||[]){
   if(!s.customerId)continue;
   const list=invoices.get(s.customerId)??[];
   list.push(s);
   invoices.set(s.customerId,list);
  }
  for(const customer of db.customers||[])for(const invoice of openKhataInvoices(customer,invoices.get(customer.id)??[])){
   add(customer.id,{id:invoice.id,date:invoice.date,amount:invoice.remaining});
  }
 }
 else{for(const p of db.purchases||[]){if(p.paymentStatus!=="Purchased on Credit (Udhaar)")continue;add(p.supplierId,{id:p.id,date:p.date,amount:p.total});}}
 const rows=parties.map(p=>({id:p.id,name:p.name,...estimateOutstandingAge("totalDue" in p?p.totalDue:p.totalPayable,charges.get(p.id)||[],today)})).filter(r=>r.balance>0||r.issues.length).sort((a,b)=>b.balance-a.balance);
 const total=blank();for(const r of rows)for(const k of keys)total[k]+=Math.round(r.buckets[k]*100);for(const k of keys)total[k]/=100;
 return {rows,total,unlinked,keys};
}
