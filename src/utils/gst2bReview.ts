import type {Database} from "../types";
// Local comparison only. GST portal evidence and tax amounts in book records
// must be checked separately; a gross match is never proof of ITC eligibility.
type Obj=Record<string,unknown>;
const obj=(v:unknown):Obj=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Obj:{};
const arr=(v:unknown):unknown[]=>Array.isArray(v)?v:[];
const clean=(v:unknown)=>typeof v==="string"?v.trim().toUpperCase():"";
const gstin=(v:unknown)=>/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(clean(v))?clean(v):"";
const paise=(v:unknown)=>{if(typeof v!=="number"&&typeof v!=="string")return null;const s=String(v).trim();if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))return null;return Math.round(Number(s)*100);};
const date=(v:unknown)=>{if(typeof v!=="string")return "";const m=/^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(v.trim());const s=m?m[3]+"-"+m[2]+"-"+m[1]:v.trim();if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s)))return "";return new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s?s:"";};
type PortalRow={gstin:string;ref:string;date:string;gross:number;itc:string;reverseCharge:string};
export function reviewGst2b(input:unknown,db:Pick<Database,"purchases"|"suppliers">,ownGstin:string){
 const root=obj(input),data=obj(root.docdata);
 if(!Array.isArray(data.b2b)&&!Array.isArray(root.b2b))throw Error("Expected GSTR-2B B2B invoice data.");
 const own=gstin(ownGstin),fileGstin=gstin(root.gstin||data.gstin);
 if(!own||!fileGstin||own!==fileGstin)throw Error("Verify shop GSTIN in Settings; the imported GSTIN must match.");
 const suppliers=new Map((db.suppliers||[]).map(s=>[s.id,gstin(s.gstin)]));
 const book=new Map<string,{gross:number;dates:Set<string>;count:number;invalid:boolean}>();
 let unlinked=0,invalidPortal=0;
 for(const p of db.purchases||[]){const id=p.supplierId?suppliers.get(p.supplierId):"",ref=clean(p.invoiceRef),amount=paise(p.total);
  if(!id||!ref){unlinked++;continue;}const key=id+"|"+ref;
  const row=book.get(key)||{gross:0,dates:new Set<string>(),count:0,invalid:false};
  row.count++;const day=date(p.date);if(!day||amount===null)row.invalid=true;else{row.gross+=amount;row.dates.add(day);}book.set(key,row);
 }
 const portal:PortalRow[]=[];
 for(const s0 of arr(data.b2b??root.b2b)){const s=obj(s0),id=gstin(s.ctin);for(const i0 of arr(s.inv)){if(portal.length+invalidPortal>=10000)throw Error("Limit 10,000 B2B invoices per file.");const i=obj(i0),ref=clean(i.inum),day=date(i.dt),gross=paise(i.val);
  if(!id||!ref||!day||gross===null){invalidPortal++;continue;}portal.push({gstin:id,ref,date:day,gross:gross/100,itc:clean(i.itcavl)||"UNKNOWN",reverseCharge:clean(i.rev)||"UNKNOWN"});
 }}
 const frequency=new Map<string,number>();for(const p of portal){const key=p.gstin+"|"+p.ref;frequency.set(key,(frequency.get(key)||0)+1);}
 const rows=portal.map(p=>{const key=p.gstin+"|"+p.ref,b=book.get(key);
  let status="No linked purchase found";
  if((frequency.get(key)||0)>1)status="Duplicate portal reference — verify";
  else if(b){if(b.invalid||b.dates.size!==1)status="Ambiguous or invalid book records";else if(!b.dates.has(p.date))status="Book date differs — verify original bill";else if(b.gross!==Math.round(p.gross*100))status="Gross amount differs";else status="Gross and date match — review ITC separately";}
  return {...p,bookGross:b&&!b.invalid?b.gross/100:null,bookDate:b?[...b.dates].join(", "):"",status};
 });
 const notes=arr(data.cdnr??root.cdnr).reduce<number>((n,x)=>n+arr(obj(x).nt).length,0);
 return {rows,invalidPortal,unlinked,notes,period:clean(root.rtnprd||data.rtnprd),grossMatches:rows.filter(r=>r.status==="Gross and date match — review ITC separately").length};
}
