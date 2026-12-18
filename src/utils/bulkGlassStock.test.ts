import { describe, expect, it } from "vitest";
import type { Database } from "../types";
import { prepareBulkGlassStock, type GlassStockRow } from "./bulkGlassStock";
import { consumeFIFO, fifoCostTotal, getAvailableStock } from "./fifoEngine";

const first: GlassStockRow = {
  category: "Tempered Glass", name: "Super X 280", pieces: "100",
  original: "15.50", confidential: "40", selling: "100", mrp: "199",
};
const second: GlassStockRow = {
  ...first, category: "Curved Glass", name: "Curved 9D", pieces: "50", original: "25.75",
};
const empty = () => ({ products: [], stockBatches: [] } as unknown as Database);

describe("bulk glass stock", () => {
  it("creates one live catalog item and one FIFO lot per glass model", () => {
    const { updated, products } = prepareBulkGlassStock(empty(), [first, second]);
    expect(products).toHaveLength(2);
    expect(new Set(products.map(product => product.sku)).size).toBe(2);
    expect(products[0]).toMatchObject({
      name: "Super X 280", stock: 100, photo: "", compatibleModels: [], reviewStatus: "live",
      purchasePrice: 15.50, confidentialPrice: 40, sellingPrice: 100, mrp: 199,
    });
    expect(updated.stockBatches).toHaveLength(2);
    expect(getAvailableStock(updated, products[0].id)).toBe(100);
    expect(getAvailableStock(updated, products[1].id)).toBe(50);
    expect(fifoCostTotal(consumeFIFO(updated, products[0].id, 3))).toBe(46.50);
  });

  it("preserves all existing stock if any row is invalid or duplicated", () => {
    const { updated } = prepareBulkGlassStock(empty(), [first]);
    const original = structuredClone(updated);
    for (const row of [
      { ...second, pieces: "2.3" },
      { ...second, pieces: "0" },
      { ...second, original: "15.505" },
      { ...second, confidential: "20" },
      { ...second, selling: "39" },
      { ...second, mrp: "" },
      { ...first, name: " super  x 280 " },
    ]) {
      expect(() => prepareBulkGlassStock(updated, [second, row])).toThrow(/Model 2/);
      expect(updated).toEqual(original);
    }
  });

  it("accepts the same name in separate glass categories and handles 100 models", () => {
    const many = Array.from({length: 99}, (_, i) => ({ ...first, name: `Glass ${i}` }));
    const { products, batches } = prepareBulkGlassStock(empty(), [...many, {
      ...second, name: many[0].name,
    }]);
    expect(products).toHaveLength(100);
    expect(batches.reduce((total, lot) => total + lot.qty, 0)).toBe(9950);
  });
});
