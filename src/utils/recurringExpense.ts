import type {Expense} from "../types";
const ymd=(d:Date)=>d.toISOString().slice(0,10);
function date(s:string){const d=new Date(s+"T00:00:00Z");return Number.isFinite(d.getTime())&&ymd(d)===s?d:null;}
/** Monthly plans retain the source day even after a short month. */
export function nextExpenseDate(source:string,last:string,frequency:"weekly"|"monthly"):string|null{
 const anchor=date(source),previous=date(last);if(!anchor||!previous||last<source)return null;
 if(frequency==="weekly"){previous.setUTCDate(previous.getUTCDate()+7);return ymd(previous);}
 if(frequency!=="monthly")return null;
 const month=new Date(Date.UTC(previous.getUTCFullYear(),previous.getUTCMonth()+1,1));
 const days=new Date(Date.UTC(month.getUTCFullYear(),month.getUTCMonth()+1,0)).getUTCDate();
 month.setUTCDate(Math.min(anchor.getUTCDate(),days));return ymd(month);
}
export function recurringDue(expenses:readonly Expense[],today:string){
 if(!date(today))return [];
 return expenses.flatMap(source=>{
  if(!source.recurringFrequency||source.recurringSourceId)return [];
  const last=expenses.filter(e=>e.recurringSourceId===source.id&&e.recurringDueDate&&date(e.recurringDueDate)).map(e=>e.recurringDueDate!).sort().at(-1)||source.date;
  const due=nextExpenseDate(source.date,last,source.recurringFrequency);
  return due&&due<=today?[{source,due}]:[];
 }).sort((a,b)=>a.due.localeCompare(b.due));
}
