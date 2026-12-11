import {describe,it,expect} from "vitest";
import {inventoryFifoAudit} from "./inventoryFifoAudit";
import type {Database} from "../types";
const db=(products:object[],stockBatches:object[])=>({products,stockBatches} as unknown as Database);
const product=(id:string,stock:number,extra:object={})=>({id,name:id,stock,...extra});
const batch=(id:string,productId:string,qty:number,remainingQty:number,purchasePrice:number,extra:object={})=>({id,productId,qty,remainingQty,purchasePrice,date:"2026-12-01",...extra});
describe("FIFO inventory reconciliation",()=>{
 it("values remaining batches using their actual acquisition costs",()=>{const r=inventoryFifoAudit(db([product("p",6)],[batch("a","p",5,2,100),batch("b","p",4,4,120)]),"2026-12-10");expect(r.total).toBe(680);expect(r.exceptions).toBe(0);});
 it("excludes mismatched and pending products without inventing value",()=>{const r=inventoryFifoAudit(db([product("p",8),product("q",1,{pendingCost:true})],[batch("a","p",5,5,100),batch("b","q",1,1,120)]),"2026-12-10");expect(r.total).toBe(0);expect(r.exceptions).toBe(2);});
 it("flags orphan, invalid, duplicate and future batches",()=>{const r=inventoryFifoAudit(db([product("p",2)],[batch("a","p",1,1,10),batch("a","p",1,1,10),batch("b","p",1,2,10),batch("c","unknown",1,1,10),batch("d","p",1,1,10,{date:"2026-12-11"})]),"2026-12-10");expect(r.invalidBatches).toBe(3);expect(r.orphanBatches).toBe(1);expect(r.total).toBe(0);});
});
