import {validMoney} from "./counterValidation";
import {validDay,shiftDay} from "./businessPeriod";
export type BusinessTarget={month:string;turnover:number;profit:number;collections:number};
type Store=Pick<Storage,"getItem"|"setItem">;
const validMonth=(m:string)=>/^20\d\d-(0[1-9]|1[0-2])$/.test(m);
const key=(scope:string)=>{if(!scope)throw Error("Owner session required");return "jam-owner-targets-v1:"+encodeURIComponent(scope);};
export function validTarget(t:BusinessTarget){return validMonth(t.month)&&[t.turnover,t.profit,t.collections].every(n=>validMoney(n)&&n<=1e10);}
export function targetPeriod(month:string,today:string){
 if(!validMonth(month)||!validDay(today))throw Error("Invalid month or date");
 const from=month+"-01",[year,m]=month.split("-").map(Number),last=shiftDay(new Date(Date.UTC(year,m,1)).toISOString().slice(0,10),-1);
 return {from,to:last<today?last:today,active:from<=today,totalDays:Number(last.slice(-2))};
}
export function readTargets(scope:string,storage:Pick<Storage,"getItem">=localStorage):BusinessTarget[]{
 const raw=storage.getItem(key(scope));if(raw===null)return [];
 const rows=JSON.parse(raw);
 if(!Array.isArray(rows)||rows.length>120||rows.some(t=>!t||!validTarget(t))||new Set(rows.map(t=>t.month)).size!==rows.length)throw Error("Target history needs recovery; no records changed");
 return rows;
}
export function saveTarget(scope:string,target:BusinessTarget,storage:Store=localStorage){
 if(!validTarget(target))throw Error("Enter valid amounts and month");
 const rows=readTargets(scope,storage).filter(t=>t.month!==target.month);
 if(rows.length>=120)throw Error("Monthly history limit reached");
 const next=[target,...rows].sort((a,b)=>b.month.localeCompare(a.month));storage.setItem(key(scope),JSON.stringify(next));return next;
}
export function targetProgress(target:number,actual:number){
 if(!validMoney(target)||!Number.isFinite(actual))throw Error("Invalid target or actual");
 return {target,actual,remaining:Math.max(0,Math.round((target-actual)*100)/100),percent:target>0?Math.round(actual/target*10000)/100:null};
}
