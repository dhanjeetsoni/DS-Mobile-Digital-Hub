import type {DailyGallaClosing} from "../types";
import {validMoney} from "./counterValidation";
import {round2} from "./indianCurrency";

export function parseCountedMoney(raw: string): number | null {
  const value = raw.trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const amount = Number(value);
  return validMoney(amount) ? amount : null;
}

export function latestShopClosing(closings: readonly DailyGallaClosing[] | undefined, date: string, earlier = false) {
  return closings?.reduce<DailyGallaClosing | undefined>((latest, closing) => {
    if (closing.scope === "counter" || (earlier ? closing.date >= date : closing.date !== date)) return latest;
    if (!latest || closing.date > latest.date || (closing.date === latest.date && closing.closedAt >= latest.closedAt)) return closing;
    return latest;
  },undefined);
}

export function closingVariances(cash: number | null, expectedCash: number, online: number | null, expectedOnline: number) {
  const cashDiff = cash === null ? null : round2(cash - expectedCash);
  const onlineDiff = online === null ? null : round2(online - expectedOnline);
  const exceptions: string[] = [];
  if (cashDiff) exceptions.push("Counted cash differs from expected cash. Record the reason for the variance.");
  if (onlineDiff) exceptions.push("Recorded online receipts differ from the expected total. Check bank and payment records.");
  return {cashDiff, onlineDiff, exceptions};
}
