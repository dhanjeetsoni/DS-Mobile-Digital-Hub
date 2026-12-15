import {describe,it,expect} from "vitest";
import {purchasePreflight,reconcilePrintedCosts,blankLine,reviewFromOcr,billReviewIssues,reviewTotal,emptyReview} from "./purchaseBillReview";
import {normalizePurchaseInvoiceDraft,normalizePhotoBox} from "./purchaseInvoiceDraft";
describe("purchase bill verification",()=>{
 const valid=()=>({...emptyReview(),supplier:"Vendor",invoiceRef:"B-1",invoiceDate:"2026-12-08",billTotal:125.5,payment:"Paid Cash" as const,reviewed:true,lines:[{...blankLine("1"),name:"Cable",category:"Cable",quantity:2,landedCost:62.75,sellingPrice:90,verified:true}]});
 it("keeps OCR prices unverified, even when printed rate is visible",()=>{const p=reviewFromOcr(normalizePurchaseInvoiceDraft({supplier:"S",lines:[{name:"Cable",quantity:2,unitPrice:20,gstPercent:18}]}),()=>"1");expect(p.lines[0].printedRate).toBe(20);expect(p.lines[0].landedCost).toBeNull();expect(p.lines[0].sellingPrice).toBeNull();expect(p.lines[0].verified).toBe(false);expect(billReviewIssues(p).length).toBeGreaterThan(0);});
 it("reconciles paise without rounding drift",()=>{const p=valid();expect(reviewTotal(p)).toBe(125.5);expect(billReviewIssues(p)).toEqual([]);p.billTotal=125.49;expect(billReviewIssues(p)).toContain("Verified landed line total must match the bill total.");});
 it("rejects missing prices, wrong price order, noninteger stock and phones",()=>{const p=valid();p.lines[0]={...p.lines[0],quantity:1.2,sellingPrice:10,category:"New Mobile"};expect(billReviewIssues(p).length).toBeGreaterThanOrEqual(4);});
 it("does not accept whole-invoice or invalid photo crops",()=>{expect(normalizePhotoBox({x:0,y:0,width:1,height:1})).toBeUndefined();expect(normalizePhotoBox({x:0.8,y:0,width:0.4,height:0.3})).toBeUndefined();expect(normalizePhotoBox({x:0.1,y:0.2,width:0.2,height:0.3})).toEqual({x:0.1,y:0.2,width:0.2,height:0.3});const p=valid();p.lines[0].photo="data:image/jpeg;base64,abcd";expect(billReviewIssues(p).some(x=>x.includes("photo"))).toBe(true);});
 it("does not allow duplicate existing-product references",()=>{const p=valid();p.lines=[{...p.lines[0],existingId:"x"},{...p.lines[0],id:"2",existingId:"x"}];expect(billReviewIssues(p).some(x=>x.includes("duplicate"))).toBe(true);});
});
describe("owner posting preflight",()=>{
 const product={id:"item",name:"USB Cable",brand:"Brand",category:"Cable",sellingPrice:100};
 const line={...blankLine("one"),...product,quantity:2,landedCost:50,verified:true,existingId:product.id};
 const bill={...emptyReview(),lines:[line],invoiceRef:"B-123",supplier:"Vendor",billTotal:100,invoiceDate:"2026-12-10",payment:"Paid Cash" as const,reviewed:true};
 it("catches a matching supplier reference, future date and stale catalog before posting",()=>{
  expect(purchasePreflight(bill,bill.invoiceDate,[product],[])).toEqual([]);
  const problems=purchasePreflight(bill,"2026-12-09",[{...product,sellingPrice:90}],[{supplier:" vendor ",invoiceRef:"b-123 "}]).join(" ");
  expect(problems).toContain("already appear");expect(problems).toContain("future");expect(problems).toContain("catalog changed");
 });
 it("rejects repeated or ineligible stock destinations",()=>{
  expect(purchasePreflight(bill,bill.invoiceDate,[{...product,isMobilePhone:true}],[]).join(" ")).toContain("non-serialized");
  const fresh={...line,existingId:""};
  const errors=purchasePreflight({...bill,lines:[fresh,fresh]},bill.invoiceDate,[product],[]).join(" ");
  expect(errors).toContain("matching catalog");expect(errors).toContain("repeated new item");expect(errors).toContain("repeated draft line");
 });
});

it("preserves package units and original prices when net costs reconcile",()=>{
 const draft=normalizePurchaseInvoiceDraft({
  invoiceDate:"2026-12-11",total:2994.6,lines:[
   {name:"1000 ml flask",quantity:3,unit:"PCS",unitPrice:1315,discountPercent:38,lineAmount:2445.90},
   {name:"500 ml flask",quantity:1,unit:"SET",unitPrice:885,discountPercent:38,lineAmount:548.70},
  ],
 });
 const payload=reviewFromOcr(draft,()=>"row");
 expect(payload.lines[1]).toMatchObject({printedUnit:"SET",printedRate:885,printedLineAmount:548.7,verified:false});
 expect(reconcilePrintedCosts(payload)).toEqual([815.3,548.7]);
 expect(reconcilePrintedCosts({...payload,billTotal:2994.61})).toBeNull();
 expect(reconcilePrintedCosts({...payload,lines:[{...payload.lines[0],quantity:2},payload.lines[1]]})).toBeNull();
});
