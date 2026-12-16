import {describe,it,expect} from "vitest";import {normalizePurchaseInvoiceDraft,validPurchaseAmounts} from "./purchaseInvoiceDraft";
describe("purchase invoice review",()=>{it("does not invent missing quantities, tax, or cost",()=>{const r=normalizePurchaseInvoiceDraft({supplier:" Distributor ",invoiceDate:"2026-02-30",lines:[{name:"Phone",quantity:2,unitPrice:4000,gstPercent:18},{name:"Cover",quantity:"4",unitPrice:-5},{name:""}]});expect(r.supplier).toBe("Distributor");expect(r.invoiceDate).toBe("");expect(r.total).toBeNull();expect(r.lines).toEqual([{name:"Phone",quantity:2,unitPrice:4000,gstPercent:18},{name:"Cover",quantity:null,unitPrice:null,gstPercent:null}]);});it("rejects nonfinite, fractional quantity and negative purchase price",()=>{expect(validPurchaseAmounts(2,100)).toBe(true);for(const [q,p] of [[0,10],[1.5,10],[2,NaN],[2,-1],[Infinity,1]])expect(validPurchaseAmounts(q,p)).toBe(false);});});
it("rejects fractional paise and quantity beyond the stock integer limit",()=>{expect(validPurchaseAmounts(3,12.345)).toBe(false);expect(validPurchaseAmounts(2147483648,0)).toBe(false);expect(validPurchaseAmounts(3,12.34)).toBe(true);});
it("rejects oversized OCR results before dropping any invoice lines",()=>{
 const lines=Array.from({length:100},(_,index)=>({name:`Item ${index+1}`,quantity:1,unitPrice:10}));
 expect(normalizePurchaseInvoiceDraft({lines}).lines).toHaveLength(100);
 expect(()=>normalizePurchaseInvoiceDraft({lines:[...lines,{name:"Item 101"}]})).toThrow("100 items");
});
