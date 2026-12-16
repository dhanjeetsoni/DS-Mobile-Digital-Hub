import { beforeEach, expect, it, vi } from "vitest";
import { scanPurchaseInvoice } from "./aiOcr";
import { readPurchasePdfOnDevice } from "./localPurchaseInvoiceOcr";
import { readPurchaseInvoiceDraft } from "./readPurchaseInvoiceDraft";
import { PurchaseInvoiceLineLimitError } from "./purchaseInvoiceDraft";

vi.mock("./aiOcr", () => ({scanPurchaseInvoice:vi.fn()}));
vi.mock("./localPurchaseInvoiceOcr", () => ({readPurchasePdfOnDevice:vi.fn()}));

const input = new Blob(["%PDF"],{type:"application/pdf"});
const original = {mime:"application/pdf",data:"data:application/pdf;base64,fixture"};
const draft = {supplier:"QA supplier",invoiceRef:"QA-1",invoiceDate:"2026-12-12",total:100,lines:[
  {name:"Cable",quantity:2,unitPrice:20,gstPercent:null},
  {name:"Adapter",quantity:1,unitPrice:60,gstPercent:null},
]};

beforeEach(() => vi.resetAllMocks());

it("tries the on-device reader when a provider returns only part of the bill", async () => {
  vi.mocked(scanPurchaseInvoice).mockResolvedValue({...draft,lines:draft.lines.slice(0,1)});
  vi.mocked(readPurchasePdfOnDevice).mockResolvedValue(draft);
  const result = await readPurchaseInvoiceDraft(input,original,"cloud");
  expect(result.source).toBe("device");
  expect(result.draft.lines).toHaveLength(2);
});

it("uses a reconciled provider result without starting a second OCR pass", async () => {
  vi.mocked(scanPurchaseInvoice).mockResolvedValue(draft);
  expect((await readPurchaseInvoiceDraft(input,original,"cloud")).source).toBe("cloud");
  expect(readPurchasePdfOnDevice).not.toHaveBeenCalled();
});

it("keeps a partial provider draft when device reading also fails", async () => {
  vi.mocked(scanPurchaseInvoice).mockResolvedValue({...draft,lines:draft.lines.slice(0,1)});
  vi.mocked(readPurchasePdfOnDevice).mockRejectedValue(new Error("Unreadable page"));
  const result = await readPurchaseInvoiceDraft(input,original,"cloud");
  expect(result.source).toBe("cloud");
  expect(result.draft.lines).toHaveLength(1);
});

it("fails an oversized bill instead of replacing it with a partial provider draft", async () => {
  vi.mocked(scanPurchaseInvoice).mockResolvedValue({...draft,lines:draft.lines.slice(0,1)});
  vi.mocked(readPurchasePdfOnDevice).mockRejectedValue(new PurchaseInvoiceLineLimitError());
  await expect(readPurchaseInvoiceDraft(input,original,"cloud")).rejects.toThrow("100 items");
});

it("keeps the provider line limit failure even when no invoice rows were returned", async () => {
  vi.mocked(scanPurchaseInvoice).mockResolvedValue({lineLimitExceeded:true,lines:[]});
  await expect(readPurchaseInvoiceDraft(input,original,"cloud")).rejects.toThrow("100 items");
  expect(readPurchasePdfOnDevice).not.toHaveBeenCalled();
});
