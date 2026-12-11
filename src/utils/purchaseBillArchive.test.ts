import {purchaseDocumentMime,decodePurchaseDocument,purchaseFileLimit} from "../../supabase/functions/ai-gateway/purchase-document";
import {describe,it,expect} from "vitest";
import {originalBillPath} from "./purchaseBillArchive";
const store="11111111-1111-4111-8111-111111111111",id="22222222-2222-4222-8222-222222222222",hash="a".repeat(64);
describe("private supplier bill originals",()=>{
 it("binds object key to exact store, draft and SHA-256",()=>expect(originalBillPath(store,{id,hash})).toBe(store+"/"+id+"/"+hash));
 it("rejects traversal, foreign path fragments and malformed hashes",()=>{expect(()=>originalBillPath("../other",{id,hash})).toThrow();expect(()=>originalBillPath(store,{id:"../other",hash})).toThrow();expect(()=>originalBillPath(store,{id,hash:"../x"})).toThrow();});
 it("detects real supported image signatures independently of supplied file extension",()=>{expect(purchaseDocumentMime(Uint8Array.from([137,80,78,71,13,10,26,10]))).toBe("image/png");expect(purchaseDocumentMime(Uint8Array.from([255,216,255]))).toBe("image/jpeg");expect(purchaseDocumentMime(new TextEncoder().encode("RIFF0000WEBP"))).toBe("image/webp");expect(purchaseDocumentMime(new TextEncoder().encode("<svg>"))).toBeNull();});
});

it("checks PDF signature, MIME and decoded size before provider dispatch",()=>{
 const pdf=btoa("%PDF-1.7 data");
 expect(decodePurchaseDocument("data:application/pdf;base64,"+pdf)?.mimeType).toBe("application/pdf");
 for(const input of ["data:image/png;base64,"+pdf,"data:application/pdf;base64,"+btoa("<html>"),"data:application/pdf;base64,%",
   "data:application/pdf;base64,"+"A".repeat(Math.ceil(purchaseFileLimit/3)*4)])
   expect(decodePurchaseDocument(input)).toBeNull();
});
