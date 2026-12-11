import type {Sale} from "../types";
import {paymentAllocationValid} from "./retailIntegrity";

type ReceiptPayment = Pick<Sale,"splitPayments"|"amountPaid"|"dueAmount"|"total">;

export function receiptSplitLines(sale: ReceiptPayment): ReadonlyArray<readonly [string,number]> {
  const split = sale.splitPayments;
  if (!split || !paymentAllocationValid(sale.total,[sale.amountPaid,sale.dueAmount]) ||
      !paymentAllocationValid(sale.amountPaid,[split.cash,split.upi,split.card]) ||
      !paymentAllocationValid(sale.dueAmount,[split.credit])) return [];
  return [["Cash",split.cash],["UPI",split.upi],["Card",split.card]] as const;
}

export function payableInvoiceBalance(sale: Omit<ReceiptPayment,"splitPayments"> & Pick<Sale,"invoiceNo"|"status"|"isFinance">) {
  if ((sale.status!=="Due" && sale.status!=="Partial") || sale.isFinance ||
      sale.invoiceNo.startsWith("OFF-") || sale.dueAmount<=0 ||
      !paymentAllocationValid(sale.total,[sale.amountPaid,sale.dueAmount])) return null;
  return sale.dueAmount;
}
