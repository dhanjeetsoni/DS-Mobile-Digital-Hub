import type {Database} from "../types";
import {buildDayBusinessReview} from "./dayBusinessReview";
export type PeriodPreset="today"|"yesterday"|"week"|"month"|"quarter"|"year"|"custom";
export function validDay(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;}
export function shiftDay(s:string,days:number){if(!validDay(s))throw Error("Invalid date");const d=new Date(s+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export function shiftCalendarMonths(day:string,months:number):string|null{
 if(!validDay(day)||!Number.isInteger(months)||months<0)return null;
 const target=new Date(day+"T00:00:00Z");
 const originalDay=target.getUTCDate();
 target.setUTCMonth(target.getUTCMonth()+months,1);
 if(!Number.isFinite(target.getTime())||target.getUTCFullYear()>9999)return null;
 const last=new Date(target);
 last.setUTCMonth(last.getUTCMonth()+1,0);
 target.setUTCDate(Math.min(originalDay,last.getUTCDate()));
 return target.toISOString().slice(0,10);
}
export function periodFor(p:Exclude<PeriodPreset,"custom">,today:string){if(!validDay(today))throw Error("Invalid date");const d=new Date(today+"T00:00:00Z");const year=d.getUTCFullYear(),month=d.getUTCMonth();const first=(m:number)=>new Date(Date.UTC(year,m,1)).toISOString().slice(0,10);
 if(p==="yesterday"){const day=shiftDay(today,-1);return {from:day,to:day};}
 if(p==="week")return {from:shiftDay(today,-((d.getUTCDay()+6)%7)),to:today};
 if(p==="month")return {from:first(month),to:today};
 if(p==="quarter")return {from:first(Math.floor(month/3)*3),to:today};
 if(p==="year")return {from:first(0),to:today};
 return {from:today,to:today};
}
export function priorPeriod(from:string,to:string){if(!validDay(from)||!validDay(to)||from>to)throw Error("Invalid report dates");const length=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;return {from:shiftDay(from,-length),to:shiftDay(from,-1)};}
const cents=(n:number)=>Math.round(n*100)/100;
export function growth(current:number,previous:number){return previous>0?cents((current-previous)/previous*100):null;}
export function compareBusinessPeriods(db:Database,from:string,to:string){
 const previous=priorPeriod(from,to),current=buildDayBusinessReview(db,from,to),prior=buildDayBusinessReview(db,previous.from,previous.to);
 const metrics=[["Net turnover",current.turnover,prior.turnover],["Estimated net profit",current.netProfit,prior.netProfit],["Operating expenses",current.expense,prior.expense],["Khata collected",current.customerPaid,prior.customerPaid],["Recorded cash out",current.outflow.cash,prior.outflow.cash]] as const;
 return {current,previous,metrics:metrics.map(([name,now,before])=>({name,now,before,delta:cents(now-before),growth:growth(now,before)}))};
}
export function inventoryCapitalReview(db:Pick<Database,"products"|"sales">,asOf:string){
 if(!validDay(asOf))throw Error("Invalid date");
 const from=shiftDay(asOf,-29),sold=new Map<string,{qty:number;last:string}>();
 for(const s of db.sales||[]){if(s.status==="Cancelled"||!validDay(s.date)||s.date>asOf)continue;for(const i of s.items||[]){if(i.isService||i.isGift||!i.productId||!Number.isFinite(i.qty)||i.qty<=0)continue;const row=sold.get(i.productId)||{qty:0,last:""};if(s.date>=from)row.qty+=i.qty;if(s.date>row.last)row.last=s.date;sold.set(i.productId,row);}}
 let valuePaise=0,sellingPaise=0,unknownCost=0,pending=0;const rows=[];
 for(const p of db.products||[]){if(p.reviewStatus==="pending_review"){pending++;continue;}if(!Number.isFinite(p.stock)||p.stock<=0)continue;
  const known=!p.pendingCost&&p.purchasePrice!=null&&Number.isFinite(p.purchasePrice)&&p.purchasePrice>=0;
  const cost=known?Math.round(p.purchasePrice!*100)*p.stock:null;
  if(cost===null)unknownCost++;else valuePaise+=cost;
  if(Number.isFinite(p.sellingPrice)&&p.sellingPrice>=0)sellingPaise+=Math.round(p.sellingPrice*100)*p.stock;
  const sale=sold.get(p.id),created=p.createdAt?.slice(0,10)||"",last=validDay(created)&&created<=asOf?([created,sale?.last||""].sort().at(-1)||""):sale?.last||"";
  const days=last?Math.floor((Date.parse(asOf)-Date.parse(last))/86400000):null;
  rows.push({id:p.id,name:p.name,stock:p.stock,knownCost:cost===null?null:cents(cost/100),billed30:sale?.qty||0,daysSinceActivity:days,coverageDays:sale?.qty?cents(p.stock*30/sale.qty):null});
 }
 const idle=rows.filter(r=>r.daysSinceActivity!==null&&r.daysSinceActivity>=60).sort((a,b)=>(b.knownCost||0)-(a.knownCost||0));
 const replenish=rows.filter(r=>r.coverageDays!==null&&r.coverageDays<=7).sort((a,b)=>a.coverageDays!-b.coverageDays!);
 return {knownValue:cents(valuePaise/100),sellingValue:cents(sellingPaise/100),unknownCost,pending,idle,idleKnownValue:cents(idle.reduce((a,r)=>a+(r.knownCost||0),0)),replenish};
}
