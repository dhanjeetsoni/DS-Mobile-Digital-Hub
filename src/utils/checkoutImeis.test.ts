import { describe, expect, it } from "vitest";
import type { CartItem, Database, IMEIUnit } from "../types";
import { needsCheckoutImeiSync, prepareCheckoutImeis } from "./checkoutImeis";

const sampleImei = "490154203237518";
const secondImei = "356938035643809";
const phone = { id: "nokia", name: "QA Nokia", category: "New Mobile", stock: 1 };
const item = { productId: phone.id, name: phone.name, category: phone.category, qty: 1 } as CartItem;
const unit = { id: "unit", productId: phone.id, imei1: sampleImei, imei2: secondImei, status: "In Stock" } as IMEIUnit;
const owner = { owner: true, linkNew: true, cloudStock: () => 1 };

function fixture(units: IMEIUnit[] = [], stock = 1) {
  return { products: [{ ...phone, units, stock }], imeiRegistry: units,
    stockBatches: [{ productId: phone.id, qty: stock, remainingQty: stock, purchasePrice: 400 }] } as Database;
}

describe("phone checkout", () => {
  it("validates a provided IMEI and confirms a new legacy stock link", () => {
    const db = fixture();
    expect(() => prepareCheckoutImeis(db, [{ ...item, imeiDraft: ["123"] }], owner)).toThrow(/15-digit IMEI/);
    expect(() => prepareCheckoutImeis(db, [{ ...item, imeiDraft: [sampleImei] }], { ...owner, linkNew: false })).toThrow(/confirm/);
    expect(() => prepareCheckoutImeis(db, [{ ...item, imeiDraft: ["490154203237519"] }], owner)).toThrow(/Check the digits/);
    expect(db.products[0].units).toEqual([]);
  });
  it("posts a blank IMEI as a quantity-only line for owner or staff without assigning registered stock", () => {
    const db = fixture([unit], 2);
    for (const isOwner of [true, false]) {
      const result = prepareCheckoutImeis(db, [{ ...item, qty: 2, imeiDraft: ["", " "] }], { ...owner, owner: isOwner });
      expect(result.items[0]).toMatchObject({ selectedImeis: [], imeiOmitted: true, qty: 2 });
      expect(result.updated).toBe(db);
      expect(needsCheckoutImeiSync(db, result.items)).toBe(false);
    }
  });
  it("links to a unit already counted without changing stock, prices or FIFO", () => {
    const db = fixture();
    const draft = [{ ...item, imeiDraft: [sampleImei] }];
    const result = prepareCheckoutImeis(db, draft, owner);
    expect(result.items[0].selectedImeis).toEqual([sampleImei]);
    expect(result.updated.products[0]).toMatchObject({ stock: 1, units: [{ imei1: sampleImei, status: "In Stock" }] });
    expect(result.updated.stockBatches).toEqual(db.stockBatches);
    expect(result.updated.imeiRegistry[0].id).toBe(result.updated.products[0].units?.[0].id);
    expect(needsCheckoutImeiSync(db, result.items)).toBe(true);
    expect(needsCheckoutImeiSync(result.updated, result.items)).toBe(false);
    expect(prepareCheckoutImeis(result.updated, draft, owner).updated).toBe(result.updated);
  });
  it("maps a registered second slot to the primary and rejects sold, duplicate and over-capacity units", () => {
    const db = fixture([unit]);
    expect(prepareCheckoutImeis(db, [{ ...item, imeiDraft: [secondImei] }], owner).items[0].selectedImeis).toEqual([sampleImei]);
    expect(() => prepareCheckoutImeis(db, [{ ...item, qty: 2, imeiDraft: [sampleImei,secondImei] }], owner)).toThrow(/different IMEI/);
    expect(() => prepareCheckoutImeis(db, [{ ...item, imeiDraft: ["352099001761481"] }], owner)).toThrow(/already have an IMEI/);
    const sold = fixture([{ ...unit, status: "Sold" }]);
    expect(() => prepareCheckoutImeis(sold, [{ ...item, imeiDraft: [sampleImei] }], owner)).toThrow(/sold or unavailable/);
    expect(() => needsCheckoutImeiSync(sold, [{ ...item, selectedImeis: [sampleImei] }])).toThrow(/unavailable in synced stock/);
  });
  it("keeps staff registry private and forwards their exact entry for backend verification", () => {
    const db = fixture();
    const result = prepareCheckoutImeis(db, [{ ...item, imeiDraft: [sampleImei] }], { ...owner, owner: false });
    expect(result.updated).toBe(db);
    expect(result.items[0].selectedImeis).toEqual([sampleImei]);
    expect(result.items[0].imeiDraft).toBeUndefined();
  });
});
