import {invoke,isTauri} from "@tauri-apps/api/core";
export {invoke,isTauri};
export function b64(bytes:Uint8Array){let binary="";for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(binary);}
export function from64(s:string){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
export async function saveFile(name:string,bytes:Uint8Array,mime="application/pdf"){
 if(isTauri())return invoke<boolean>("save_file",{name,data:b64(bytes),mime});
 const a=document.createElement("a"),url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:mime}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);return true;
}
export async function openPrint(bytes:Uint8Array,name:string,width:number,height:number,color:boolean,duplex:boolean){
 if(isTauri())return invoke<string>("print_pdf",{data:b64(bytes),name,width,height,color,duplex});
 const url=URL.createObjectURL(new Blob([bytes as BlobPart],{type:"application/pdf"}));const p=window.open(url,"_blank");if(!p){URL.revokeObjectURL(url);throw new Error("Allow the PDF preview popup or download the PDF.");}setTimeout(()=>URL.revokeObjectURL(url),60000);return "";
}
