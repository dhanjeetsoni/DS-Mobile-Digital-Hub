import {describe,it,expect} from "vitest";
import {gstWorksheet,emptyGstLine,type GstLine} from "./gstWorksheet";
const line=(p:Partial<GstLine>={}):GstLine=>({...emptyGstLine(),name:"Cable",rate:"100",taxRate:"18",treatment:"taxable",...p});
describe("GST worksheet",()=>{
 it("calculates mixed rates, discount and tax exclusive invoices",()=>{const x=gstWorksheet([line({quantity:"2",discount:"10"}),line({rate:"50",taxRate:"5"})],"intra-state");expect(x.totals).toEqual({net:240,cgst:18.35,sgst:18.35,utgst:0,igst:0,tax:36.7,total:276.7});});
 it("backs out inclusive tax without adding it twice",()=>{const x=gstWorksheet([line({rate:"118",inclusive:true})],"inter-state");expect(x.totals).toMatchObject({net:100,igst:18,total:118,cgst:0,sgst:0});});
 it("preserves odd paise and UT split",()=>{const x=gstWorksheet([line({rate:"0.05"})],"intra-ut");expect(x.totals).toMatchObject({net:0.05,cgst:0.01,utgst:0,sgst:0,tax:0.01,total:0.06});});
 it("handles fraction quantities and explicit exempt treatment",()=>{const x=gstWorksheet([line({quantity:"1.125",rate:"20",taxRate:"0",treatment:"exempt"})],"inter-state");expect(x.totals.total).toBe(22.5);});
 it("rejects unknown or conflicting treatment, negative rates, excessive discount, invalid decimals and zero quantity",()=>{for(const p of [{quantity:"0"},{rate:"-1"},{rate:"1.001"},{discount:"101"},{taxRate:"18",treatment:"exempt"},{taxRate:"0"},{taxRate:"abc"},{hsn:"ABCD"}] as Partial<GstLine>[])expect(()=>gstWorksheet([line(p)],"intra-state")).toThrow();});
 it("does not infer zero-rated exports or change a stored tax rate",()=>{expect(()=>gstWorksheet([line({treatment:"export" as any})],"inter-state")).toThrow();expect(gstWorksheet([line({taxRate:"12"})],"inter-state").totals.tax).toBe(12);});
});
