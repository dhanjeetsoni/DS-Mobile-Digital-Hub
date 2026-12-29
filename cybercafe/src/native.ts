import {invoke,isTauri} from "@tauri-apps/api/core";
export {invoke,isTauri};
export type PrinterDevice={id:string;name:string;kind:string;status:string;detail:string;isDefault:boolean;direct:boolean};
export const android=()=>/Android/i.test(navigator.userAgent);
const selectedKey="jacc.selected-printer.v1",networkKey="jacc.network-printers.v1";
export function getSelectedPrinter(){return localStorage.getItem(selectedKey)||"";}
export function setSelectedPrinter(id:string){if(id)localStorage.setItem(selectedKey,id);else localStorage.removeItem(selectedKey);}
export function savedNetworkPrinters():PrinterDevice[]{try{const a=JSON.parse(localStorage.getItem(networkKey)||"[]");return Array.isArray(a)?a.filter((p:PrinterDevice)=>typeof p.id==="string"&&p.id.startsWith("ipp:ipp")).slice(0,12):[];}catch{return []}}
export function saveNetworkPrinter(p:PrinterDevice){localStorage.setItem(networkKey,JSON.stringify([p,...savedNetworkPrinters().filter(x=>x.id!==p.id)].slice(0,12)));}
export function forgetNetworkPrinter(id:string){localStorage.setItem(networkKey,JSON.stringify(savedNetworkPrinters().filter(p=>p.id!==id)));if(getSelectedPrinter()===id)setSelectedPrinter("");}
export async function listPrinters(){return invoke<PrinterDevice[]>("printer_devices");}
export async function checkNetworkPrinter(uri:string){return invoke<PrinterDevice>("check_network_printer",{uri});}
export function b64(bytes:Uint8Array){let binary="";for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);}
export function from64(s:string){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
export async function saveFile(name:string,bytes:Uint8Array,mime="application/pdf"){
 if(isTauri())return invoke<boolean>("save_file",{name,data:b64(bytes),mime});
 const a=document.createElement("a"),url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:mime}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);return true;
}
export async function openPrint(bytes:Uint8Array,name:string,width:number,height:number,color:boolean,duplex:boolean,dpi=300){
 if(isTauri()){
  let id=getSelectedPrinter();
  if(!id){if(android())id="system:android";else{const devices=await listPrinters(),selected=devices.find(p=>p.isDefault&&p.direct);if(!selected)throw new Error("Select an installed printer in Connected printers.");id=selected.id;}}
  if(id.startsWith("ipp:"))return invoke<string>("print_network_pdf",{uri:id.slice(4),data:b64(bytes),name,width,height,color,duplex});
  if(id.startsWith("win:")){
   let session="";
   try{const {rasterPrintPages}=await import("./documents");await rasterPrintPages(bytes,dpi,async pages=>{session=await invoke<string>("print_begin",{printer:id.slice(4),name,width,height,color,duplex,pages,dpi});},async(index,data)=>{await invoke("print_page",{id:session,index,data})});return await invoke<string>("print_submit",{id:session});}
   catch(e){if(session)await invoke("print_abort",{id:session}).catch(()=>{});throw e;}
  }
  if(android()&&id==="system:android")return invoke<string>("print_pdf",{data:b64(bytes),name,width,height,color,duplex});
  throw new Error("The chosen printer is not available. Select a compatible printer.");
 }
 const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:"application/pdf"}));const p=window.open(url,"_blank");if(!p){URL.revokeObjectURL(url);throw new Error("Allow the PDF preview popup or download the PDF.");}setTimeout(()=>URL.revokeObjectURL(url),60000);return "";
}
