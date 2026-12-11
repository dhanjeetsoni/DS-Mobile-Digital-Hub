import {calculateEstimate,type EstimateDocument} from "../utils/estimateDocument";
export type SavedEstimate={document:EstimateDocument;savedAt:string;state:"active"|"cancelled"};
type Store=Pick<Storage,"getItem"|"setItem">;
const key=(scope:string)=>{if(!scope)throw Error("Owner session required");return "jam-estimate-history-v1:"+encodeURIComponent(scope);};
export function readEstimates(scope:string,storage:Pick<Storage,"getItem">=localStorage):SavedEstimate[]{
 const raw=storage.getItem(key(scope));if(raw===null)return [];
 const records=JSON.parse(raw);
 if(!Array.isArray(records)||records.length>500||new Set(records.map(r=>r?.document?.id)).size!==records.length)throw Error("Estimate history requires recovery; no records changed");
 for(const r of records){if(!r||!["active","cancelled"].includes(r.state)||!Number.isFinite(Date.parse(r.savedAt)))throw Error("Invalid estimate history");calculateEstimate(r.document);}
 return records;
}
export function saveEstimate(scope:string,document:EstimateDocument,storage:Store=localStorage){
 calculateEstimate(document);const records=readEstimates(scope,storage);
 if(records.some(r=>r.document.id===document.id))throw Error("This reference is already saved. Create a revision with a new reference.");
 if(records.length>=500)throw Error("History limit reached. Export records before requesting archive support.");
 const saved:SavedEstimate={document:structuredClone(document),savedAt:new Date().toISOString(),state:"active"};
 const next=[saved,...records];storage.setItem(key(scope),JSON.stringify(next));return next;
}
export function cancelEstimate(scope:string,id:string,storage:Store=localStorage){
 const records=readEstimates(scope,storage);
 if(!records.some(r=>r.document.id===id&&r.state==="active"))throw Error("Active estimate not found");
 const next=records.map(r=>r.document.id===id?{...r,state:"cancelled" as const}:r);storage.setItem(key(scope),JSON.stringify(next));return next;
}
