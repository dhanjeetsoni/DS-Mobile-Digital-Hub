import type {Database} from "../types";
import {validDay,shiftDay,periodFor} from "./businessPeriod";
export type ProfitRange="7d"|"30d"|"thisMonth"|"all";
export function profitRange(db:Database,range:ProfitRange,today:string){
 if(!validDay(today))throw Error("Invalid report date.");
 if(range==="7d"||range==="30d")return {from:shiftDay(today,range==="7d"?-6:-29),to:today};
 if(range==="thisMonth")return periodFor("month",today);
 return {from:"0001-01-01",to:today};
}
export function businessCycle(month:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error("Invalid business cycle.");
 const [year,m]=month.split("-").map(Number);return {from:month+"-02",to:`${m===12?year+1:year}-${String(m===12?1:m+1).padStart(2,"0")}-01`};
}
export function cycleMonth(today:string){if(!validDay(today))throw Error("Invalid date");return (today.endsWith("-01")?shiftDay(today,-1):today).slice(0,7);}
export function cycleWeek(from:string,day:string){if(!validDay(from)||!validDay(day)||day<from)throw Error("Invalid cycle day");return Math.floor((Date.parse(day)-Date.parse(from))/604800000)+1;}
