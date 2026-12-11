import {describe,it,expect} from "vitest";
import {encryptCheckpoint,decryptCheckpoint,validateCheckpoint,validBackupPassword,verifyCheckpoint} from "./encryptedBackup";
const password="test passphrase only 123";
const payload={store_state:[{state:{settings:{shopName:"PRIVATE_TEST_SHOP"}}}],sales:[],sale_items:[],products:[],accounting_events:[]};
const metadata={storeId:"test-store",backupId:"test-id",exportedAt:"2026-11-27T00:00:00Z",counts:Object.fromEntries(Object.entries(payload).map(([k,v])=>[k,v.length]))};
const fixture={...metadata,format:"dsmdh-business-v1",sha256:"a".repeat(64),payload};
it("preserves exact database numbers and rejects a checkpoint with a mismatched SHA-256",async()=>{
 const payloadText=JSON.stringify(payload).replace('"sales":[]','"sales":[{"total":49.7500,"journalId":9007199254740993}]');
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payloadText))),n=>n.toString(16).padStart(2,"0")).join("");
 const exact={...metadata,format:"dsmdh-business-v2",formatVersion:3,counts:{...fixture.counts,sales:1},payloadText,sha256};
 expect((await decryptCheckpoint(await encryptCheckpoint(exact,password),password)).payloadText).toBe(payloadText);
 await expect(verifyCheckpoint({...exact,payloadText:JSON.stringify(JSON.parse(payloadText))})).rejects.toThrow("checksum mismatch");
},20000);
describe("encrypted checkpoint",()=>{it("roundtrips and keeps private content out of envelope",async()=>{const a=await encryptCheckpoint(fixture,password);expect(a).not.toContain("PRIVATE_TEST_SHOP");expect(await decryptCheckpoint(a,password)).toEqual(fixture);const b=await encryptCheckpoint(fixture,password);expect(a).not.toEqual(b);},20000);it("rejects wrong passwords and modified ciphertext",async()=>{const a=await encryptCheckpoint(fixture,password);await expect(decryptCheckpoint(a,"different password 456")).rejects.toThrow("Wrong passphrase");const e=JSON.parse(a);e.data=(e.data[0]==="A"?"B":"A")+e.data.slice(1);await expect(decryptCheckpoint(JSON.stringify(e),password)).rejects.toThrow("Wrong passphrase");},20000);it("rejects incomplete backup, wrong shop, weak password and altered KDF",async()=>{expect(()=>validateCheckpoint({...fixture,counts:{...fixture.counts,sales:1}})).toThrow();expect(()=>validateCheckpoint(fixture,"other")).toThrow();expect(validBackupPassword("short")).toBe(false);const a=await encryptCheckpoint(fixture,password);await expect(decryptCheckpoint(JSON.stringify({...JSON.parse(a),iterations:1}),password)).rejects.toThrow("Unsupported");},20000);});
