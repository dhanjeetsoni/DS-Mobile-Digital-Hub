import {expect, it, vi} from "vitest";
import type {Database, Sale} from "../types";
import {generateReceiptImageCard} from "./receiptImageGenerator";

it("labels a cancelled receipt image and includes its recorded refund", async () => {
  const fillText = vi.fn();
  const context = {
    fillText,
    createLinearGradient: () => ({addColorStop:vi.fn()}),
    fillRect:vi.fn(), beginPath:vi.fn(), roundRect:vi.fn(), fill:vi.fn(),
    moveTo:vi.fn(), lineTo:vi.fn(), stroke:vi.fn(),
  };
  vi.stubGlobal("document",{
    createElement: () => ({getContext: () => context,toDataURL: () => "data:image/png;"}),
  });
  try {
    await generateReceiptImageCard({
      db:{settings:{shopName:"QA Shop"}} as Database,
      sale:{invoiceNo:"QA-1",date:"2026-12-21",payment:"Cash",subtotal:100,total:100,
        status:"Cancelled",cancelRefund:{amount:100,date:"2026-12-22",method:"Cash"},items:[]} as Sale,
    });
    const labels = fillText.mock.calls.map(([label]) => label).join("\n");
    expect(labels).toContain("CANCELLED INVOICE");
    expect(labels).toContain("ORIGINAL TOTAL");
    expect(labels).toContain("Refund recorded: ₹100 via Cash");
    expect(labels).not.toMatch(/PAID IN FULL|GRAND TOTAL/);
  } finally {
    vi.unstubAllGlobals();
  }
});
