import {describe,it,expect} from "vitest";
import {imageMime,originalBillPath} from "./purchaseBillArchive";
const store="11111111-1111-4111-8111-111111111111",id="22222222-2222-4222-8222-222222222222",hash="a".repeat(64);
describe("private supplier bill originals",()=>{
 it("binds object key to exact store, draft and SHA-256",()=>expect(originalBillPath(store,{id,hash})).toBe(store+"/"+id+"/"+hash));
 it("rejects traversal, foreign path fragments and malformed hashes",()=>{expect(()=>originalBillPath("../other",{id,hash})).toThrow();expect(()=>originalBillPath(store,{id:"../other",hash})).toThrow();expect(()=>originalBillPath(store,{id,hash:"../x"})).toThrow();});
 it("detects real supported image signatures independently of supplied file extension",()=>{expect(imageMime(Uint8Array.from([137,80,78,71,13,10,26,10]))).toBe("image/png");expect(imageMime(Uint8Array.from([255,216,255]))).toBe("image/jpeg");expect(imageMime(new TextEncoder().encode("RIFF0000WEBP"))).toBe("image/webp");expect(()=>imageMime(new TextEncoder().encode("<svg>"))).toThrow();});
});
