import {describe,expect,it} from "vitest";
import {decodePurchaseDocument} from "../../supabase/functions/ai-gateway/purchase-document";
import {readPurchaseOcr,syntheticPurchasePdf,validSyntheticPurchaseOcr} from "../../supabase/functions/ai-gateway/purchase-ocr";

describe("live purchase PDF diagnostic fixture",()=>{
  it("produces a supported PDF with printed fields and a valid cross-reference offset",()=>{
    const fixture=syntheticPurchasePdf();
    expect(decodePurchaseDocument("data:application/pdf;base64,"+fixture)?.mimeType).toBe("application/pdf");
    const text=atob(fixture);
    const xref=Number(text.match(/startxref\n(\d+)[\s\S]*%%EOF/)?.[1]);
    expect(text.slice(xref,xref+4)).toBe("xref");
    expect(text).toContain("Invoice No. UPGRADE-OCR-019");
    expect(text).toContain("USB Cable | 2 | PCS | 50.00 | 100.00");
    expect(text).toContain("Invoice total: INR 100.00");
  });

  it("requires the exact reference, amount, quantity and rate from the provider",()=>{
    const data={invoiceRef:"UPGRADE-OCR-019",invoiceDate:"2026-12-11",total:100,lines:[{name:"USB Cable",quantity:2,unitPrice:50}]};
    expect(validSyntheticPurchaseOcr(readPurchaseOcr(JSON.stringify(data)))).toBe(true);
    expect(validSyntheticPurchaseOcr({...data,total:101})).toBe(false);
    expect(validSyntheticPurchaseOcr({...data,lines:[{name:"USB Cable",quantity:1,unitPrice:100}]})).toBe(false);
  });

  it("rejects unreadable output and permits a partial result for manual review",()=>{
    expect(()=>readPurchaseOcr("not JSON")).toThrow(/readable invoice/);
    expect(()=>readPurchaseOcr('{"lines":[]}')).toThrow(/No supplier/);
    expect(readPurchaseOcr('{"invoiceRef":"A-1","lines":[]}').invoiceRef).toBe("A-1");
    expect(readPurchaseOcr('{"lineLimitExceeded":true,"lines":[]}')).toEqual({lineLimitExceeded:true,lines:[]});
    expect(readPurchaseOcr(JSON.stringify({lines:Array.from({length:101},()=>({name:"Test item"}))})))
      .toEqual({lineLimitExceeded:true,lines:[]});
  });
});
