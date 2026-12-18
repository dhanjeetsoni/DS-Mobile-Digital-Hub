import type { Database, Product } from "../types";
import { stockDraftError, validStockQuantity } from "./counterValidation";
import { addStockBatch, genBarcode, genSku, todayStr, uid } from "./fifoEngine";
import { GLASS_CATEGORY, productKey } from "./glassStock";

export const GLASS_STOCK_CATEGORIES = [GLASS_CATEGORY, "Curved Glass"] as const;
export const MAX_BULK_GLASS_MODELS = 100;

export interface GlassStockRow {
  category: typeof GLASS_STOCK_CATEGORIES[number];
  name: string;
  pieces: string;
  original: string;
  confidential: string;
  selling: string;
  mrp: string;
}

const priceInput = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/;
const glassKey = (category: string, name: string) => JSON.stringify([productKey(category), productKey(name)]);

export function glassPieces(value: string) {
  const quantity = Number(value);
  return /^\d+$/.test(value) && validStockQuantity(quantity, 1) ? quantity : 0;
}

export function prepareBulkGlassStock(db: Database, rows: GlassStockRow[]) {
  if (!rows.length || rows.length > MAX_BULK_GLASS_MODELS) {
    throw new Error(`Enter 1 to ${MAX_BULK_GLASS_MODELS} glass models.`);
  }
  const existing = new Set(db.products.map(product => glassKey(product.category || "", product.name || "")));
  const inDraft = new Set<string>();
  const entries = rows.map((row, index) => {
    const name = row.name.trim().replace(/\s+/g, " ");
    const pieces = glassPieces(row.pieces);
    const fail = (message: string): never => { throw new Error(`Model ${index + 1}: ${message}`); };

    if (!name || name.length > 160) fail("Enter a glass model name (up to 160 characters).");
    if (!GLASS_STOCK_CATEGORIES.includes(row.category)) fail("Choose a glass type.");
    if (!pieces) fail("Enter a positive whole number of pieces.");
    const key = glassKey(row.category, name);
    if (inDraft.has(key)) fail("This glass model is already in this list.");
    if (existing.has(key)) fail("This glass model is already in Inventory. Use Adjust quantity to add pieces.");
    inDraft.add(key);

    if (![row.original, row.confidential, row.selling, row.mrp].every(value => priceInput.test(value))) {
      fail("Enter all four unit prices using up to two decimal places.");
    }
    const prices = {
      purchase: Number(row.original),
      confidential: Number(row.confidential),
      selling: Number(row.selling),
      mrp: Number(row.mrp),
    };
    const error = stockDraftError({ ...prices, quantity: pieces, minimumQuantity: 1 });
    if (error) fail(error);
    return { name, category: row.category, pieces, ...prices };
  });

  const date = todayStr();
  const createdAt = new Date().toISOString();
  const products = entries.map(({ name, category, pieces, purchase, confidential, selling, mrp }): Product => ({
    id: uid("p"),
    name,
    category,
    brand: "",
    sku: genSku("GLS"),
    barcode: genBarcode(),
    photo: "",
    photos: [],
    purchasePrice: purchase,
    pendingCost: false,
    confidentialPrice: confidential || null,
    sellingPrice: selling,
    mrp: mrp || null,
    stock: pieces,
    minStock: 0,
    warrantyEnabled: false,
    warrantyMonths: 0,
    requireCustomerDetails: false,
    supplier: "",
    notes: "",
    compatibleModels: [],
    createdAt,
    reviewStatus: "live",
  }));
  const updated = { ...db, products: [...db.products, ...products], stockBatches: [...(db.stockBatches || [])] };
  for (const product of products) {
    addStockBatch(updated, product.id, product.stock, product.purchasePrice ?? 0, date, {
      source: "opening-stock", ref: product.id,
    });
  }
  return { updated, products, batches: updated.stockBatches.slice(-products.length) };
}
