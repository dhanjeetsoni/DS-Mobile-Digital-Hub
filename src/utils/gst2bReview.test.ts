import {describe,it,expect} from "vitest";
import {reviewGst2b} from "./gst2bReview";
import type {Database} from "../types";
const shop="10ABCDE1234F1Z5",vendor="10PQRSX5678Y1Z3";
const make=(extra:object={})=>({suppliers:[{id:"s",gstin:vendor}],purchases:[{supplierId:"s",invoiceRef:"A/1",date:"2026-12-01",total:100},{supplierId:"s",invoiceRef:"A/1",date:"2026-12-01",total:18}],...extra} as unknown as Database);
const input=(patch:object={})=>({gstin:shop,docdata:{b2b:[{ctin:vendor,inv:[{inum:"a/1",dt:"01-12-2026",val:118,itcavl:"N",rev:"N",...patch}]}]}});
describe("local GSTR-2B review",()=>{
 it("groups multi-line linked purchases without interpreting gross match as ITC",()=>{const r=reviewGst2b(input(),make(),shop);expect(r.grossMatches).toBe(1);expect(r.rows[0]).toMatchObject({gross:118,bookGross:118,itc:"N"});});
 it("rejects wrong business or invalid format",()=>{expect(()=>reviewGst2b(input(),make(),vendor)).toThrow();expect(()=>reviewGst2b({},make(),shop)).toThrow();});
 it("flags missing or mismatched invoice, date, invalid amount",()=>{expect(reviewGst2b(input({val:119}),make(),shop).rows[0].status).toBe("Gross amount differs");expect(reviewGst2b(input({dt:"02-12-2026"}),make(),shop).rows[0].status).toContain("Book date differs");expect(reviewGst2b(input({inum:"B/2"}),make(),shop).grossMatches).toBe(0);expect(reviewGst2b(input({val:"wrong"}),make(),shop).invalidPortal).toBe(1);});
 it("never silently merges duplicates or ambiguous book dates",()=>{const x=input();x.docdata.b2b[0].inv.push({...x.docdata.b2b[0].inv[0]});expect(reviewGst2b(x,make(),shop).grossMatches).toBe(0);const d=make();d.purchases[1].date="2026-12-02";expect(reviewGst2b(input(),d,shop).rows[0].status).toContain("Ambiguous");});
});
