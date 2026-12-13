import {describe,it,expect} from "vitest";import {makeMediaEntry,encryptMediaArchive,decryptMediaArchive,validateMediaArchive,mediaBytes,mediaHash} from "./mediaArchive";
const pass="test archive passphrase 123";
describe("encrypted media recovery",()=>{it("authenticates exact bytes and shop identity",async()=>{const bytes=new TextEncoder().encode("PRIVATE MEDIA DATA"),entry=await makeMediaEntry("private.jpg","image/jpeg",bytes),archive={format:"dsmdh-media-v1",storeId:"test",scope:"private" as const,createdAt:"2026-11-27T00:00:00Z",entries:[entry]};const e=await encryptMediaArchive(archive,pass);expect(e).not.toContain("private.jpg");const d=await decryptMediaArchive(e,pass,"test");expect(await mediaHash(mediaBytes(d.entries[0].data))).toBe(entry.sha256);await expect(decryptMediaArchive(e,pass,"other")).rejects.toThrow();await expect(decryptMediaArchive(e,"incorrect passphrase")).rejects.toThrow();},20000);it("rejects traversal, duplicates and changed bytes",async()=>{const entry=await makeMediaEntry("a.jpg","image/jpeg",new Uint8Array([1,2,3])),a={format:"dsmdh-media-v1",storeId:"test",scope:"public",createdAt:"2026-11-27T00:00:00Z",entries:[entry]};await expect(validateMediaArchive({...a,entries:[{...entry,name:"../a.jpg"}]})).rejects.toThrow();await expect(validateMediaArchive({...a,entries:[entry,entry]})).rejects.toThrow();await expect(validateMediaArchive({...a,entries:[{...entry,data:"AAAA"}]})).rejects.toThrow();});});

it("restores private bill and warranty photo bytes in an isolated target",async()=>{
  const sale="31d5081a-e721-43b8-a339-ef9bd60cb245";
  const file="71b36a42-b180-4d71-a06f-d378892f8dac.jpg";
  const claim="92cb2efd-5361-42ea-9f91-0b7019708058";
  const names=[sale+"--"+file,[sale,claim,file].join("--")];
  const input=new Uint8Array([255,216,255,224,32,255,217]);
  const entries=await Promise.all(names.map(name=>makeMediaEntry(name,"image/jpeg",input)));
  const archive={format:"dsmdh-media-v1",storeId:"isolated-shop",scope:"bill-photos" as const,createdAt:"2026-12-13T00:00:00Z",entries};
  const encrypted=await encryptMediaArchive(archive,pass);
  const decoded=await decryptMediaArchive(encrypted,pass,"isolated-shop");
  expect(decoded.scope).toBe("bill-photos");
  const restored=new Map(decoded.entries.map(entry=>[entry.name,new Blob([mediaBytes(entry.data)],{type:entry.type})]));
  expect([...restored.keys()]).toEqual(names);
  for(const [index,blob] of [...restored.values()].entries()){
    expect(await mediaHash(new Uint8Array(await blob.arrayBuffer()))).toBe(entries[index].sha256);
  }
},20000);
