import {describe,it,expect} from "vitest";
import {recentCounterProducts,findLikelyDuplicate,rankRecentServices} from "./quickCounter";
import type {Sale,SaleItem} from "../types";
const item=(id:string,extra:Partial<SaleItem>={}):SaleItem=>({productId:id,qty:1,...extra} as SaleItem);
const sale=(date:string,items:SaleItem[],status:Sale["status"]="Paid")=>({date,time:"12:00",status,items});
describe("recent counter products",()=>{it("uses current authorized catalog and newest distinct valid sales",()=>{expect(recentCounterProducts([sale("2026-01-01",[item("a")]),sale("2026-01-02",[item("b"),item("a"),item("gift",{isGift:true}),item("returned",{returnedQty:1}),item("other-shop")]),sale("2026-01-03",[item("c")],"Cancelled")],[{id:"a"},{id:"b"},{id:"c"},{id:"gift"},{id:"returned"}]).map(x=>x.id)).toEqual(["b","a"]);});it("caps the quick rail",()=>{expect(recentCounterProducts([sale("2026-01-01",[item("a"),item("b")])],[{id:"a"},{id:"b"}],1)).toEqual([{id:"a"}]);});});

it("warns only on matching name, brand and category",()=>{const p={name:"Galaxy S24",brand:"Samsung",category:"Phone"};expect(findLikelyDuplicate([p],{...p,name:" galaxy  s24 "})).toBe(p);expect(findLikelyDuplicate([p],{...p,name:"Galaxy S23"})).toBeUndefined();expect(findLikelyDuplicate([p],{...p,brand:""})).toBeUndefined();});

it("ranks actual service rate usage without conflating rates",()=>{const a={serviceType:"Xerox",rate:2},b={serviceType:"Xerox",rate:3};expect(rankRecentServices([a,b],[{serviceType:"Xerox",ratePerUnit:3}])).toEqual([b,a]);});
