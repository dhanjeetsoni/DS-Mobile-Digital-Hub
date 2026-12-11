import {describe,it,expect} from "vitest";
import {calculateEstimate,estimateHtml,type EstimateDocument} from "./estimateDocument";
const doc:EstimateDocument={id:"EST-1",kind:"Quotation",issued:"2026-12-10",validUntil:"2026-12-17",customer:"A",lines:[{name:"Cable",quantity:3,price:99.99,discount:0.01}],notes:""};
describe("non-posting commercial documents",()=>{
 it("preserves paise exactly",()=>expect(calculateEstimate(doc)).toMatchObject({subtotal:299.97,discount:0.01,total:299.96}));
 it("rejects excess discount and bad expiry",()=>{expect(()=>calculateEstimate({...doc,validUntil:"2026-12-09"})).toThrow();expect(()=>calculateEstimate({...doc,lines:[{...doc.lines[0],discount:300}]})).toThrow();});
 it("escapes customer and notes and labels output non-tax",()=>{const h=estimateHtml({...doc,customer:"<script>alert(1)</script>"},{shopName:"Shop",address:"A",phone:"B"});expect(h).not.toContain("<script>");expect(h).toContain("&lt;script&gt;");expect(h).toContain("not a tax invoice");});
});
