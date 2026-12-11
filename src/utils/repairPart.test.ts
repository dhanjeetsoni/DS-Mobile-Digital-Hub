import {it,expect} from "vitest";
import {takeRepairPart} from "./repairPart";
import type {Database} from "../types";

const imei = "123456789012345";
function inventory(cost?: number) {
  return {products:[{id:"p",sku:"QA",name:"Part",stock:1,sellingPrice:20,units:[{imei1:imei,status:"In Stock"}]}],
    stockBatches:[{id:"lot",productId:"p",remainingQty:1,purchasePrice:cost}]} as unknown as Database;
}

it("records the chosen physical unit and allows staff to issue a cost-redacted spare",()=>{
  const db=inventory();
  expect(takeRepairPart(db,"p",imei,false)).toEqual({productId:"p",sku:"QA",name:"Part",qty:1,sellingRate:20,costPrice:undefined,imei});
  expect(db.products[0].stock).toBe(0);
  expect(db.stockBatches[0].remainingQty).toBe(0);
  expect(db.products[0].units?.[0].status).toBe("Installed in repair");
  expect(db.stockBatches[0].purchasePrice).toBeUndefined();
});
it("retains all stock when the serial, cost or FIFO coverage is invalid",()=>{
  const db=inventory();
  expect(()=>takeRepairPart(db,"p","",true)).toThrow(/physical unit/);
  expect(()=>takeRepairPart(db,"p",imei,true)).toThrow(/cost/);
  db.stockBatches[0].purchasePrice=10.25;
  db.stockBatches[0].remainingQty=0.5;
  expect(()=>takeRepairPart(db,"p",imei,true)).toThrow(/Insufficient/);
  expect(db.products[0].stock).toBe(1);
  expect(db.stockBatches[0].remainingQty).toBe(0.5);
  expect(db.products[0].units?.[0].status).toBe("In Stock");
});
