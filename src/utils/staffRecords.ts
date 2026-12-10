import type {StaffAttendanceRecord,StaffIncentiveRecord,Sale} from "../types";
import {validMoney} from "./counterValidation";
export const optionalCash=(raw:string):number|undefined=>{const s=raw.trim();if(!s)return undefined;if(!/^\d+(?:\.\d{1,2})?$/.test(s)||!validMoney(Number(s)))throw Error("Enter a non-negative cash amount with at most two decimals.");return Number(s);};
export function closeAttendance(records:StaffAttendanceRecord[],id:string,cash:string,time:string,notes:string){
 const r=records.find(x=>x.id===id);
 if(!r||r.voidedAt||r.outTime||r.status!=="Present")throw Error("This shift is not active. Refresh the register.");
 const amount=optionalCash(cash);
 return records.map(x=>x.id===id?{...x,outTime:time,status:"Handover Completed" as const,gallaClosingHandover:amount,notes:notes.trim()?[x.notes,"Out: "+notes.trim()].filter(Boolean).join(" | "):x.notes}:x);
}
export function canStartShift(records:StaffAttendanceRecord[],staffId:string,staffName:string,today:string){
 return !records.some(x=>!x.voidedAt&&(x.staffId?x.staffId===staffId:x.staffName===staffName)&&((!x.outTime&&x.status==="Present")||(x.date===today&&["Leave","Half-Day"].includes(x.status))));
}
export function staffBilledSales(sales:Sale[],month:string,name?:string){
 const seen=new Set<string>();let paise=0;for(const s of sales){if(!s.id||seen.has(s.id)||s.status==="Cancelled"||!s.date?.startsWith(month+"-")||(name&&s.staffName!==name)||!validMoney(s.total))continue;seen.add(s.id);paise+=Math.round(s.total*100);}
 return paise/100;
}
export function settleIncentives(records:StaffIncentiveRecord[],ids:string[],paidAt:string,notes:string){
 const keys=new Set(ids);if(!keys.size||!notes.trim())throw Error("Select records and enter payment evidence.");
 const chosen=records.filter(r=>keys.has(r.id));if(chosen.length!==keys.size||chosen.some(r=>r.status!=="Pending"||!validMoney(r.incentiveEarned)||r.incentiveEarned<=0))throw Error("Pending incentives changed or need verification.");
 return records.map(r=>keys.has(r.id)?{...r,status:"Paid Out" as const,paidAt,paidNotes:notes.trim()}:r);
}
