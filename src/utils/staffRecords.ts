import type {StaffAttendanceRecord,StaffIncentiveRecord} from "../types";
import {validMoney} from "./counterValidation";
export const optionalCash=(raw:string):number|undefined=>{const s=raw.trim();if(!s)return undefined;if(!/^\d+(?:\.\d{1,2})?$/.test(s)||!validMoney(Number(s)))throw Error("Enter a non-negative cash amount with at most two decimals.");return Number(s);};
export function closeAttendance(records:StaffAttendanceRecord[],id:string,cash:string,time:string,notes:string,owner=false){
 const r=records.find(x=>x.id===id);
 if(!r||r.voidedAt||r.outTime||r.status!=="Present")throw Error("This shift is not active. Refresh the register.");
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||time<r.inTime)throw Error("Check the shift closing time.");
 if(notes.trim().length>1000)throw Error("Handover note must fit in 1000 characters.");
 const amount=optionalCash(cash);
 return records.map(x=>x.id===id?{...x,outTime:time,status:"Handover Completed" as const,gallaClosingHandover:amount,staffHandoverNote:notes.trim()||undefined,verifiedByOwner:owner}:x);
}
export function canStartShift(records:StaffAttendanceRecord[],staffId:string,staffName:string,today:string){
 return !records.some(x=>!x.voidedAt&&(x.staffId?x.staffId===staffId:x.staffName===staffName)&&((!x.outTime&&x.status==="Present")||(x.date===today&&["Leave","Half-Day"].includes(x.status))));
}
export function staffPerformanceGross(rows:{staff_id:string;staff_name:string;total_sales:number|string}[],name?:string):number|null{
 const selected=name?rows.filter(r=>r.staff_name===name):rows;
 if(name&&selected.length!==1)return null;
 const seen=new Set<string>();let paise=0;
 for(const r of selected){const n=typeof r.total_sales==="string"&&r.total_sales.trim()!==""?Number(r.total_sales):r.total_sales;if(!r.staff_id||seen.has(r.staff_id)||!validMoney(n))return null;seen.add(r.staff_id);paise+=Math.round(n*100);if(!Number.isSafeInteger(paise))return null;}
 return paise/100;
}
export function settleIncentives(records:StaffIncentiveRecord[],ids:string[],paidAt:string,notes:string){
 const keys=new Set(ids);if(!keys.size||!notes.trim())throw Error("Select records and enter payment evidence.");
 const chosen=records.filter(r=>keys.has(r.id));if(chosen.length!==keys.size||chosen.some(r=>r.status!=="Pending"||!validMoney(r.incentiveEarned)||r.incentiveEarned<=0))throw Error("Pending incentives changed or need verification.");
 return records.map(r=>keys.has(r.id)?{...r,status:"Paid Out" as const,paidAt,paidNotes:notes.trim()}:r);
}
