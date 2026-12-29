export const PAPERS: Record<string,[number,number]> = {A4:[210,297], A5:[148,210], A3:[297,420],Legal:[215.9,355.6],Letter:[215.9,279.4],"4×6":[101.6,152.4],"5×7":[127,177.8],Custom:[210,297]};
export const SIZES:Record<string,[number,number]> = {"Passport 35×45":[35,45],"2×2 inch":[50.8,50.8],"Stamp 20×25":[20,25],"ID card":[85.6,53.98],"Aadhaar copy":[85.6,53.98],"PAN card":[85.6,53.98],"Voter ID":[85.6,53.98],"Driving licence":[85.6,53.98],"Ayushman card":[85.6,53.98],"Custom":[35,45]};
export type Layout = {paper:string;width:number;height:number;landscape:boolean;margin:number;gap:number;photoWidth:number;photoHeight:number;x:number;y:number;guides:boolean;border:boolean;fit:"contain"|"cover";quality:number;color:boolean;duplex:boolean;copies:number;nup:number;printer:string;presetLabel?:string};
export const baseLayout:Layout = {paper:"A4",width:210,height:297,landscape:false,margin:5,gap:3,photoWidth:35,photoHeight:45,x:0,y:0,guides:true,border:false,fit:"cover",quality:300,color:true,duplex:false,copies:1,nup:1,printer:""};
export type Place = {source:number;x:number;y:number;w:number;h:number};
export type Sheet = Place[];
export const mmToPt=(n:number)=>n*72/25.4;
export function paperDimensions(l:Layout):[number,number]{const p=l.paper==="Custom"?[l.width,l.height] as [number,number]:(PAPERS[l.paper]||PAPERS.A4);return l.landscape?[p[1],p[0]]:p;}
export function gridSheets(sources:number[], l:Layout):Sheet[]{
 const [w,h]=paperDimensions(l), m=l.margin, g=l.gap, pw=l.photoWidth,ph=l.photoHeight;
 if (![w,h,m,g,pw,ph,l.x,l.y].every(Number.isFinite)||pw<=0||ph<=0||m<0||g<0||l.x<0||l.y<0) throw new Error("Enter valid positive dimensions and placement.");
 const nx=Math.floor((w-2*m-l.x+g)/(pw+g)),ny=Math.floor((h-2*m-l.y+g)/(ph+g));
 if(nx<1||ny<1)throw new Error("Selected size and position do not fit the printable paper.");
 const per=nx*ny;const sheets:Sheet[]=[];
 sources.forEach((source,i)=>{const slot=i%per,j=Math.floor(i/per);(sheets[j]??=[]).push({source,x:m+l.x+(slot%nx)*(pw+g),y:m+l.y+Math.floor(slot/nx)*(ph+g),w:pw,h:ph});});
 return sheets;
}
export function documentSheets(sources:number[],l:Layout):Sheet[]{
 const [w,h]=paperDimensions(l),n=l.nup; if(![1,2,4,6,8,9].includes(n))throw new Error("Invalid pages per sheet.");
 const cols=n===1?1:n===2?1:n===9?3:2, rows=Math.ceil(n/cols);
 const pw=(w-2*l.margin-(cols-1)*l.gap)/cols,ph=(h-2*l.margin-(rows-1)*l.gap)/rows;
 if(pw<=0||ph<=0)throw new Error("Margins leave no printable space.");
 const sheets:Sheet[]=[]; sources.forEach((source,i)=>{const slot=i%n;(sheets[Math.floor(i/n)]??=[]).push({source,x:l.margin+(slot%cols)*(pw+l.gap),y:l.margin+Math.floor(slot/cols)*(ph+l.gap),w:pw,h:ph});}); return sheets;
}
export function parsePages(input:string,count:number){if(!input.trim())return Array.from({length:count},(_,i)=>i); const out:number[]=[];for(const token of input.split(",")){const m=token.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);if(!m)throw new Error("Use page numbers like 1,3,5-8.");const a=Number(m[1]),b=Number(m[2]??a);if(a<1||b<a||b>count)throw new Error("Page range is outside the document.");for(let i=a;i<=b;i++)if(!out.includes(i-1))out.push(i-1);}return out;}
export const isoDay=(date=new Date())=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);
export const money=(p:number)=>"₹"+(p/100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
export function paise(s:string|number){const v=Number(s);if(!Number.isFinite(v)||v<0||v>1e7)throw new Error("Enter a valid amount.");return Math.round(v*100);}
export const uid=()=>crypto.randomUUID();
export type Rate={id:string;name:string;unit:string;price:number;cost:number};
export const defaultRates:Rate[]=[{id:"bw",name:"B&W print",unit:"side",price:500,cost:100},{id:"colour",name:"Colour print",unit:"side",price:1500,cost:400},{id:"id",name:"ID card print",unit:"card",price:1000,cost:200},{id:"photo",name:"Passport photo",unit:"photo",price:1000,cost:200},{id:"pdf",name:"PDF / document service",unit:"job",price:2000,cost:0},{id:"form",name:"Online form",unit:"job",price:5000,cost:0},{id:"scan",name:"Document scan",unit:"page",price:1000,cost:0}];
export type Line={name:string;qty:number;price:number;cost:number};
export type Payment={method:"Cash"|"UPI"|"Card"|"Khata";amount:number};
export type Bill={id:string;at:string;day:string;operator:string;customer:string;lines:Line[];payments:Payment[];jobId?:string;voidAt?:string;telegram:"off"|"pending"|"text-sent"|"sent"|"uncertain"};
export type Job={id:string;at:string;title:string;pages:number;paper:string;sheets:number;copies:number;status:"queued"|"submitted"|"completed"|"cancelled"|"failed";stockUsed:boolean;ink:number;billId?:string;rateId?:string;quantity?:number;nativeId?:string};
export type Expense={id:string;day:string;name:string;amount:number;method:"Cash"|"UPI"|"Card"};
export type Profile={name:string;layout:Layout};
export type Collection={id:string;billId:string;day:string;at:string;method:"Cash"|"UPI"|"Card";amount:number};
export type Store={schema:1;collections?:Collection[];rates:Rate[];bills:Bill[];jobs:Job[];expenses:Expense[];presets:Record<string,Layout>;printers:Profile[];stock:Record<string,number>;ink:number;lowPaper:number;inkPerSide:number;opening:Record<string,number>;telegram:boolean};
export const initialStore=():Store=>({schema:1,collections:[],rates:defaultRates,bills:[],jobs:[],expenses:[],presets:{},printers:[],stock:{},ink:0,lowPaper:20,inkPerSide:1,opening:{},telegram:false});
export const billTotal=(b:Bill)=>b.lines.reduce((s,l)=>s+l.qty*l.price,0);
export const billCost=(b:Bill)=>b.lines.reduce((s,l)=>s+l.qty*l.cost,0);
export function makeBill(operator:string,customer:string,lines:Line[],payments:Payment[],jobId?:string,telegram=false):Bill{
 if(!lines.length||lines.some(l=>!l.name.trim()||!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>100000||!Number.isSafeInteger(l.price)||l.price<0||!Number.isSafeInteger(l.cost)||l.cost<0))throw new Error("Invalid bill lines.");
 const at=new Date();const b:Bill={id:uid(),at:at.toISOString(),day:isoDay(at),operator,customer:customer.trim().slice(0,100),lines,payments,jobId,telegram:telegram?"pending":"off"};
 if(!Number.isSafeInteger(billTotal(b))||!Number.isSafeInteger(billCost(b))||payments.some(p=>!Number.isSafeInteger(p.amount)||p.amount<0||!["Cash","UPI","Card","Khata"].includes(p.method))||payments.reduce((s,p)=>s+p.amount,0)!==billTotal(b))throw new Error("Payment amounts must equal the bill total.");
 return b;
}
export function addBill(s:Store,b:Bill):Store{
 if(s.bills.some(x=>x.id===b.id||b.jobId&&x.jobId===b.jobId&&!x.voidAt))throw new Error("This job already has a bill.");
 if(b.jobId&&!s.jobs.some(j=>j.id===b.jobId&&j.status==="completed"))throw new Error("Confirm the print before billing.");
 return {...s,bills:[b,...s.bills],jobs:s.jobs.map(j=>j.id===b.jobId?{...j,billId:b.id}:j)};
}
export function confirmJob(s:Store,id:string):Store{
 const j=s.jobs.find(j=>j.id===id);if(!j||!["queued","submitted","failed"].includes(j.status))throw new Error("Print job cannot be confirmed again.");
 return {...s,jobs:s.jobs.map(x=>x.id===id?{...x,status:"completed",stockUsed:true}:x),stock:{...s.stock,[j.paper]:(s.stock[j.paper]||0)-j.sheets},ink:s.ink-j.ink};
}
export function due(s:Store,b:Bill){return b.voidAt?0:Math.max(0,b.payments.filter(p=>p.method==="Khata").reduce((v,p)=>v+p.amount,0)-(s.collections||[]).filter(c=>c.billId===b.id).reduce((v,c)=>v+c.amount,0));}
export function collect(s:Store,billId:string,method:Collection["method"],amount:number):Store{
 const b=s.bills.find(b=>b.id===billId);if(!b||!Number.isSafeInteger(amount)||amount<=0||amount>due(s,b))throw new Error("Collection must be positive and within the unpaid balance.");
 const now=new Date();return {...s,collections:[{id:uid(),billId,day:isoDay(now),at:now.toISOString(),method,amount},...(s.collections||[])]};
}
export function daily(s:Store,day:string){
 const sales=s.bills.filter(b=>b.day===day),refunds=s.bills.filter(b=>b.voidAt&&isoDay(new Date(b.voidAt))===day),e=s.expenses.filter(e=>e.day===day);
 const total=sales.reduce((v,b)=>v+billTotal(b),0)-refunds.reduce((v,b)=>v+billTotal(b),0);
 const cost=sales.reduce((v,b)=>v+billCost(b),0)-refunds.filter(b=>!b.jobId).reduce((v,b)=>v+billCost(b),0),expenses=e.reduce((v,e)=>v+e.amount,0);
 const paid:Record<string,number>={Cash:0,UPI:0,Card:0,Khata:0};
 for(const b of sales)for(const p of b.payments)paid[p.method]+=p.amount;
 for(const c of (s.collections||[]).filter(c=>c.day===day)){paid[c.method]+=c.amount;paid.Khata-=c.amount;}
 for(const b of refunds){for(const p of b.payments)paid[p.method]-=p.amount;for(const c of (s.collections||[]).filter(c=>c.billId===b.id)){paid[c.method]-=c.amount;paid.Khata+=c.amount;}}
 return {total,cost,expenses,profit:total-cost-expenses,paid,cash:(s.opening[day]||0)+paid.Cash-e.filter(x=>x.method==="Cash").reduce((v,e)=>v+e.amount,0),count:sales.length};
}
export function validateStore(input:unknown):Store {
 const s=input as Store;
 if(!s||s.schema!==1||!Array.isArray(s.bills)||!Array.isArray(s.jobs)||!Array.isArray(s.rates)||!Array.isArray(s.expenses)||!Array.isArray(s.printers)||!s.presets||!s.stock||!s.opening||!Number.isFinite(s.ink)||!Number.isFinite(s.lowPaper)||!Number.isFinite(s.inkPerSide))throw new Error("Invalid CyberCafe backup.");
 const ids=new Set<string>();
 for(const b of s.bills){if(!b.id||ids.has(b.id)||!Array.isArray(b.lines)||!Array.isArray(b.payments)||!b.lines.length||b.lines.some(l=>typeof l.name!=="string"||!Number.isSafeInteger(l.qty)||l.qty<1||!Number.isSafeInteger(l.price)||l.price<0||!Number.isSafeInteger(l.cost)||l.cost<0)||b.payments.some(p=>!["Cash","UPI","Card","Khata"].includes(p.method)||!Number.isSafeInteger(p.amount)||p.amount<0)||!Number.isSafeInteger(billTotal(b))||b.payments.reduce((v,p)=>v+p.amount,0)!==billTotal(b))throw new Error("Invalid or duplicate bill in backup.");ids.add(b.id);}
 for(const r of s.rates)if(!r.id||typeof r.name!=="string"||!Number.isSafeInteger(r.price)||r.price<0||!Number.isSafeInteger(r.cost)||r.cost<0)throw new Error("Invalid rate.");
 for(const e of s.expenses)if(!e.id||!Number.isSafeInteger(e.amount)||e.amount<0)throw new Error("Invalid expense.");
 for(const v of [...Object.values(s.stock),...Object.values(s.opening)])if(!Number.isFinite(v))throw new Error("Invalid stock or cash count.");
 for(const c of s.collections||[]){if(!c.id||ids.has(c.id)||!s.bills.some(b=>b.id===c.billId)||!Number.isSafeInteger(c.amount)||c.amount<=0||!["Cash","UPI","Card"].includes(c.method))throw new Error("Invalid collection.");ids.add(c.id);}
 return s;
}
