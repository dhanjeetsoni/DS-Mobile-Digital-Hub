import {describe, expect, it} from "vitest";
import type {Database} from "../types";
import {writeOffLocalDamage} from "./stockDamage";

const imei = "490154203237518";
const damage = {operationId:"damage-1",productId:"phone",expectedStock:2,quantity:1,imei:"",reason:"Display damage",notes:""};

function inventory() {
  return {
    products:[{id:"phone",name:"QA Phone",stock:2,units:[{imei1:imei,status:"In Stock",costPrice:800}]}],
    stockBatches:[
      {id:"tracked",productId:"phone",remainingQty:1,purchasePrice:800,date:"2026-12-01"},
      {id:"untracked",productId:"phone",remainingQty:1,purchasePrice:1000,date:"2026-12-02"},
    ],
  } as unknown as Database;
}

describe("damage write-off inventory", () => {
  it("protects the tracked cost lot when writing off untracked stock", () => {
    const original = inventory();
    const first = writeOffLocalDamage(original, damage);
    expect(first.entry.costAmount).toBe(1000);
    expect(first.state.stockBatches.map(lot => lot.remainingQty)).toEqual([1,0]);
    const second = writeOffLocalDamage(first.state,{...damage,operationId:"damage-2",imei,expectedStock:1});
    expect(second.entry.costAmount).toBe(800);
    expect(second.state.products[0].stock).toBe(0);
    expect(original.products[0].stock).toBe(2);
  });

  it("leaves stock and ledger untouched when the tracked cost has no backing lot", () => {
    const original = inventory();
    original.products[0].units![0].costPrice = 900;
    const before = structuredClone(original);
    expect(() => writeOffLocalDamage(original,damage)).toThrow(/cost needs reconciliation/);
    expect(original).toEqual(before);
  });
});
