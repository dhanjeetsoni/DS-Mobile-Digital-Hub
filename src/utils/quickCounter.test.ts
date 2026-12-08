import {describe,it,expect} from "vitest";
import {recentCounterProducts} from "./quickCounter";
import type {Sale,SaleItem} from "../types";
const item=(id:string,extra:Partial<SaleItem>={}):SaleItem=>({productId:id,qty:1,...extra} as SaleItem);
const sale=(date:string,items:SaleItem[],status:Sale["status"]="Paid")=>({date,time:"12:00",status,items});
describe("recent counter products",()=>{it("uses current authorized catalog and newest distinct valid sales",()=>{expect(recentCounterProducts([sale("2026-01-01",[item("a")]),sale("2026-01-02",[item("b"),item("a"),item("gift",{isGift:true}),item("returned",{returnedQty:1}),item("other-shop")]),sale("2026-01-03",[item("c")],"Cancelled")],[{id:"a"},{id:"b"},{id:"c"},{id:"gift"},{id:"returned"}]).map(x=>x.id)).toEqual(["b","a"]);});it("caps the quick rail",()=>{expect(recentCounterProducts([sale("2026-01-01",[item("a"),item("b")])],[{id:"a"},{id:"b"}],1)).toEqual([{id:"a"}]);});});
