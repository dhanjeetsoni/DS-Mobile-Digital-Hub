import type {Database} from "../types";
import {scopedQueueRows} from "./scopedRecovery";

export const billModules = {
  pos: "POS billing",
  xerox: "Cybercafe / Xerox",
  sim: "SIM activation",
  "repair-advance": "Repair advance",
  "repair-delivery": "Repair delivery",
  income: "Other income",
  exchange: "Exchange",
  return: "Return",
  "sale-correction": "Sale correction",
  other: "Other Telegram bills",
} as const;

type BillModule = keyof typeof billModules;
type SyncStatus = "pending" | "syncing" | "failed" | "review" | "synced";
type TelegramStatus = "missing" | "pending" | "sending" | "failed" | "sent";

export interface CounterBill {
  key: string;
  operationId?: string | null;
  reference: string;
  localReference?: string | null;
  module: BillModule;
  recordedAt: string;
  sync: SyncStatus;
  telegram?: TelegramStatus | null;
  textSent?: boolean;
  pdfSent?: boolean;
  waitingForBot?: boolean;
  retryScheduled?: boolean;
  outboxId?: string | null;
  canRetry?: boolean;
}

type CashSources = Pick<Database,"xeroxEntries"|"extraIncome"|"jobs"|"simActivations">;
type Scope = {profileId: string; storeId: string};
type Delta = {base: CashSources; local: CashSources; conflicts?: readonly string[]};

const queueDefinitions = {
  sale: {module:"pos", wrapper:"sale", reference:"invoiceNo"},
  sale_cancel: {module:"sale-correction", wrapper:"cancellation", reference:"invoiceNo"},
  return: {module:"return", wrapper:"returnRecord", reference:"returnNo"},
  exchange: {module:"exchange", wrapper:"exchangeRecord", reference:"exchangeNo"},
} as const;
function queueDefinition(operation: string) {
  if (operation === "sale" || operation === "sale_cancel" || operation === "return" || operation === "exchange") return queueDefinitions[operation];
}

function nonnegative(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1_000_000_000;
}

function snapshotReceipts(state: CashSources, sync: SyncStatus): CounterBill[] {
  const bills: CounterBill[] = [];
  const add = (module: BillModule, id: string, reference: string, recordedAt: string) => {
    if (typeof id === "string" && id.length > 0 && id.length <= 150) {
      bills.push({key: module + ":" + id, module, reference, recordedAt, sync});
    }
  };
  for (const entry of state.xeroxEntries ?? []) {
    if (nonnegative(entry.totalAmount) && entry.totalAmount > 0) add("xerox", entry.id, "CYBER-" + entry.id, entry.date);
  }
  for (const entry of state.extraIncome ?? []) {
    if (nonnegative(entry.amount)) add("income", entry.id, "INCOME-" + entry.id, entry.date);
  }
  for (const entry of state.simActivations ?? []) {
    if (nonnegative(entry.collection?.amount ?? entry.frcAmount)) add("sim", entry.id, entry.actNo || "SIM-" + entry.id, entry.date);
  }
  for (const entry of state.jobs ?? []) {
    const reference = entry.jobNo || "REPAIR-" + entry.id;
    if (nonnegative(entry.advance) && entry.advance > 0) add("repair-advance", entry.id, reference + "-ADV", entry.receivedDate);
    if (entry.status === "Delivered" && nonnegative(entry.finalCharge)) add("repair-delivery", entry.id, reference + "-DEL", entry.deliveredDate || entry.receivedDate);
  }
  return bills;
}

export function pendingCounterBills(raw: readonly (readonly unknown[])[], scope: Scope, snapshot?: Delta): CounterBill[] {
  const bills = new Map<string, CounterBill>();
  function addDelta(delta: Delta, recovery?: boolean) {
    const previous = new Set(snapshotReceipts(delta.base, "synced").map(bill => bill.key));
    for (const bill of snapshotReceipts(delta.local, recovery || delta.conflicts?.length ? "review" : "pending")) {
      if (!previous.has(bill.key) && bills.get(bill.key)?.sync !== "review") bills.set(bill.key, bill);
    }
  }
  if (snapshot) addDelta(snapshot);
  const metadata = new Map(raw.map(row => [String(row[0]), row]));
  for (const row of scopedQueueRows(raw, scope)) {
    const definition = queueDefinition(row.operation);
    if (definition) {
      const record = row.payload?.payload?.[definition.wrapper] ?? row.payload?.payload;
      const reference = record?.[definition.reference];
      const key = definition.module + ":operation:" + row.id;
      const details = metadata.get(row.id);
      bills.set(key, {
        key, module: definition.module, operationId: row.id,
        reference: typeof reference === "string" && reference.trim() ? reference : row.id,
        recordedAt: String(details?.[4] ?? ""),
        sync: row.operation==="sale_cancel"&&String(details?.[6]||"").startsWith("CANCELLATION_REVIEW_REQUIRED") ? "review" : details?.[6]&&!String(details[6]).startsWith("CANCELLATION_WAIT:") ? "failed" : "pending",
      });
    } else if ((row.operation === "snapshot_conflict" || row.operation === "snapshot_recovery") && row.payload.base && row.payload.local) {
      addDelta(row.payload, row.operation === "snapshot_conflict");
    }
  }
  return [...bills.values()];
}

export function mergeCounterBills(local: CounterBill[], cloud: CounterBill[]): CounterBill[] {
  const byKey = new Map(local.map(bill => [bill.key, bill]));
  const operations = new Map(local.flatMap(bill => bill.operationId ? [[bill.operationId, bill] as const] : []));
  for (const bill of cloud) {
    const previous = bill.operationId ? operations.get(bill.operationId) : byKey.get(bill.key);
    if (previous) byKey.delete(previous.key);
    byKey.set(bill.key, {
      ...bill,
      localReference: bill.localReference || (previous?.reference !== bill.reference ? previous?.reference : undefined),
    });
  }
  return [...byKey.values()].sort((a, b) =>
    Number(isDelivered(a)) - Number(isDelivered(b)) || b.recordedAt.localeCompare(a.recordedAt) || a.key.localeCompare(b.key));
}

export function isDelivered(bill: CounterBill) {
  return bill.sync === "synced" && bill.telegram === "sent" && bill.textSent === true && bill.pdfSent === true;
}

export function billNeedsReview(bill: CounterBill) {
  return bill.sync === "failed" || bill.sync === "review" || bill.telegram === "failed" || bill.telegram === "missing"
    || bill.telegram === "sent" && !isDelivered(bill);
}
