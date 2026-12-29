import {initialStore,validateStore,type Store} from "./model";
const STORAGE="jai-ambey-cybercafe-ledger-v1";
export function loadStore():Store {const raw=localStorage.getItem(STORAGE);return raw?validateStore(JSON.parse(raw)):initialStore();}
export function saveStore(s:Store){localStorage.setItem(STORAGE,JSON.stringify(validateStore(s)));}
const encoder=new TextEncoder(),decoder=new TextDecoder();
const b64=(a:Uint8Array)=>Array.from(a,v=>String.fromCharCode(v)).join("");
async function derive(pin:string,salt:Uint8Array){const material=await crypto.subtle.importKey("raw",encoder.encode(pin),"PBKDF2",false,["deriveKey"]);return crypto.subtle.deriveKey({name:"PBKDF2",salt:salt as BufferSource,iterations:250000,hash:"SHA-256"},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);}
export async function encryptBackup(s:Store,password:string){if(password.length<8)throw new Error("Choose a backup password of at least 8 characters.");const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await derive(password,salt),data=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,encoder.encode(JSON.stringify(s)));return JSON.stringify({format:"jai-ambey-cybercafe-encrypted-v1",salt:btoa(b64(salt)),iv:btoa(b64(iv)),data:btoa(b64(new Uint8Array(data)))});}
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
export async function decryptBackup(raw:string,password:string){const o=JSON.parse(raw);if(o.format!=="jai-ambey-cybercafe-encrypted-v1")throw new Error("Unknown backup format.");const key=await derive(password,bytes(o.salt));const d=await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(o.iv)},key,bytes(o.data));return validateStore(JSON.parse(decoder.decode(d)));}
type Credential={salt:string;proof:string};
export type Credentials={owner:Credential;staff?:Credential;staffName?:string};
const AUTH="jacc-auth-v1";
export const getCredentials=():Credentials|null=>JSON.parse(localStorage.getItem(AUTH)||"null");
export function setCredentials(c:Credentials){localStorage.setItem(AUTH,JSON.stringify(c));}
async function proof(pin:string,salt:Uint8Array){const k=await crypto.subtle.importKey("raw",encoder.encode(pin),"PBKDF2",false,["deriveBits"]);const p=await crypto.subtle.deriveBits({name:"PBKDF2",salt:salt as BufferSource,iterations:250000,hash:"SHA-256"},k,256);return btoa(b64(new Uint8Array(p)));}
export async function credential(pin:string):Promise<Credential>{if(!/^\d{6,12}$/.test(pin))throw new Error("PIN must contain 6–12 digits.");const salt=crypto.getRandomValues(new Uint8Array(16));return {salt:btoa(b64(salt)),proof:await proof(pin,salt)};}
export async function verify(pin:string,c?:Credential){return !!c&&await proof(pin,bytes(c.salt))===c.proof;}
