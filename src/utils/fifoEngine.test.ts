import {describe,it,expect,vi} from "vitest";
import type {Database} from "../types";
import {consumeFIFO,consumeFifoStock,addStockBatch,fifoCostTotal,getAvailableStock,todayStr,nowTimeStr} from "./fifoEngine";
import {prepareStockAdjustment} from "./stockAdjustment";
function fixture(){const db={stockBatches:[]} as unknown as Database;addStockBatch(db,"a",2,10,"2026-11-25");addStockBatch(db,"a",3,20,"2026-11-26");return db;}
describe("FIFO transaction integrity",()=>{it("does not mutate any batch on failed allocation",()=>{const db=fixture(),before=structuredClone(db.stockBatches);expect(()=>consumeFIFO(db,"a",6)).toThrow("Insufficient stock");expect(db.stockBatches).toEqual(before);});it("allocates oldest batches and commits exact cost",()=>{const db=fixture();expect(fifoCostTotal(consumeFIFO(db,"a",3))).toBe(40);expect(getAvailableStock(db,"a")).toBe(2);});it("rejects invalid quantities without mutation",()=>{for(const qty of [NaN,Infinity,-1,0,0.001]){const db=fixture(),before=structuredClone(db.stockBatches);expect(()=>consumeFIFO(db,"a",qty)).toThrow();expect(db.stockBatches).toEqual(before);}});it("uses the shop's India calendar even across UTC midnight",()=>{vi.useFakeTimers();try{vi.setSystemTime(new Date("2026-11-26T19:00:00Z"));expect(todayStr()).toBe("2026-11-27");expect(nowTimeStr()).toBe("00:30");}finally{vi.useRealTimers();}});});


describe("FIFO cost integrity",()=>{
  it("allows a projected staff checkout to consume FIFO quantities without purchase costs",()=>{
    const db=fixture();
    for(const batch of db.stockBatches) Reflect.deleteProperty(batch,"purchasePrice");
    const before=structuredClone(db.stockBatches);
    expect(()=>consumeFIFO(db,"a",3)).toThrow("Invalid stock batch purchase cost");
    expect(()=>consumeFifoStock(db,"a",6)).toThrow("Insufficient stock");
    expect(db.stockBatches).toEqual(before);
    consumeFifoStock(db,"a",3);
    expect(db.stockBatches.map(batch=>batch.remainingQty)).toEqual([0,2]);
    expect(db.stockBatches.every(batch=>!("purchasePrice" in batch))).toBe(true);
  });
  it("rejects invalid cost in a later batch before consuming any stock",()=>{
    for(const cost of [NaN,Infinity,-Infinity,-1]){
      const db=fixture();db.stockBatches[1].purchasePrice=cost;
      const before=structuredClone(db.stockBatches);
      expect(()=>consumeFIFO(db,"a",3)).toThrow("Invalid stock batch purchase cost");
      expect(db.stockBatches).toEqual(before);
    }
  });
  it("preserves legitimate zero-cost stock",()=>{
    const db=fixture();db.stockBatches[0].purchasePrice=0;
    expect(fifoCostTotal(consumeFIFO(db,"a",2))).toBe(0);
  });
  it("refuses invalid historical cost rather than reporting false profit",()=>{
    for(const purchasePrice of [NaN,Infinity,-1]) expect(()=>fifoCostTotal([{batchId:"a",qty:1,purchasePrice}])).toThrow();
    expect(()=>fifoCostTotal([{batchId:"a",qty:NaN,purchasePrice:10}])).toThrow();
    expect(fifoCostTotal([])).toBe(0);
  });
});

describe("stock adjustment preparation",()=>{
  function inventory(stock=5) {
    const db=fixture();
    db.products=[{id:"a",name:"Wire",stock,stockUnit:"meter"} as Database["products"][number]];
    db.stockAdjustments=[];
    return db;
  }

  it("rejects a stale stock count and a bad FIFO cost without modifying stock or history",()=>{
    const mismatched=inventory(6);
    expect(()=>prepareStockAdjustment(mismatched,"a",6,3,"Audit","","adjustment-1")).toThrow("Reconcile stock");
    const db=inventory();
    db.stockBatches[1].purchasePrice=-1;
    const before=structuredClone(db);
    expect(()=>prepareStockAdjustment(db,"a",5,2,"Audit","","adjustment-1")).toThrow("Invalid stock batch purchase cost");
    expect(db).toEqual(before);
  });

  it("keeps fractional stock, FIFO batches and adjustment history in agreement",()=>{
    const db=inventory();
    const updated=prepareStockAdjustment(db,"a",5,2.75,"Audit","","adjustment-1");
    expect(db.products[0].stock).toBe(5);
    expect(db.stockAdjustments).toHaveLength(0);
    expect(updated.products[0].stock).toBe(2.75);
    expect(updated.stockBatches.map(batch=>batch.remainingQty)).toEqual([0,2.75]);
    expect(updated.stockAdjustments).toMatchObject([{id:"adjustment-1",delta:-2.25,newStock:2.75}]);
  });
});
