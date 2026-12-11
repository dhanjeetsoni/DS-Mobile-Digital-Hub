import {it,expect,vi} from "vitest";
import {cacheScopedStock,readScopedStock,availableStock,combineStockCaps,emptyStockView,pendingSaleCaps,reconcileStockRead,skuStockKey} from "./stockConsistency";
const p={id:"p",sku:"SKU",stock:10},scope="shop/staff";
it("never resurrects a pending sale from a stale or already-deducted server stock",()=>{
 const caps=pendingSaleCaps([{operation:"sale",payload:{deviceId:"d",payload:{items:[{productId:"p",sku:"SKU",qty:3,stockAfterSale:7}]}}}],"d");
 let view=reconcileStockRead(emptyStockView(scope),{p:10},caps,scope);expect(availableStock(p,view,scope)).toBe(7);
 view=reconcileStockRead(view,{p:7},caps,scope);expect(availableStock(p,view,scope)).toBe(7);
 view=reconcileStockRead(view,{p:5},caps,scope);expect(availableStock(p,view,scope)).toBe(5);
 view=reconcileStockRead(view,{p:12},{},scope);expect(availableStock(p,view,scope)).toBe(12);
});
it("uses SKU across device identifiers, preserves zero, and never leaks across scopes",()=>{
 const v=reconcileStockRead(emptyStockView(scope),{[skuStockKey("SKU")]:0},{},scope);
 expect(availableStock(p,v,scope)).toBe(0);expect(availableStock(p,v,"other")).toBe(10);
 expect(availableStock(p,reconcileStockRead(v,{}, {},scope),scope)).toBe(0);
});
it("coalesces multiple pending sales conservatively and ignores other devices and services",()=>{
 const row=(deviceId:string,items:any[])=>({operation:"sale",payload:{deviceId,payload:{items}}});
 expect(pendingSaleCaps([row("d",[{productId:"p",qty:2,stockAfterSale:8}]),row("d",[{productId:"p",qty:3,stockAfterSale:5}]),row("other",[{productId:"p",qty:5,stockAfterSale:0}]),row("d",[{productId:"p",isService:true,stockAfterSale:0}])],"d")).toEqual({p:5});
 expect(combineStockCaps({p:5},{p:7})).toEqual({p:5});
});

it("a renamed SKU or changed client alias cannot hide a confirmed available product",()=>{const first=reconcileStockRead(emptyStockView(scope),{p:7,[skuStockKey("SKU")]:7},{},scope);const renamed=reconcileStockRead(first,{p:12,[skuStockKey("NEW")]:12},{},scope);expect(availableStock(p,renamed,scope)).toBe(12);const remapped=reconcileStockRead(first,{newId:4,[skuStockKey("SKU")]:4},{},scope);expect(availableStock(p,remapped,scope)).toBe(4);});

it("offline negative adjustment reserves stock but unconfirmed increases never create sellable units",()=>{const row=(delta:number)=>({operation:"stock_adjustment",payload:{deviceId:"d",payload:{adjustment:{productId:"p",expectedStock:10,delta}}}});expect(pendingSaleCaps([row(-3),row(5)],"d")).toEqual({p:7});});

it("maintains conservative availability across 1000 offline sale, stale read, replay and restock cycles",()=>{
 let v=emptyStockView(scope);
 for(let cycle=0;cycle<1000;cycle++){
  const start=10+cycle%17,after=start-3;
  v=reconcileStockRead(v,{p:start,[skuStockKey("SKU")]:start},{},scope);
  const caps=pendingSaleCaps([{operation:"sale",payload:{deviceId:"d",payload:{items:[{productId:"p",sku:"SKU",qty:3,stockAfterSale:after}]}}}],"d");
  v=reconcileStockRead(v,{p:start,[skuStockKey("SKU")]:start},caps,scope);expect(availableStock(p,v,scope)).toBe(after);
  v=reconcileStockRead(v,{p:after,[skuStockKey("SKU")]:after},caps,scope);expect(availableStock(p,v,scope)).toBe(after);
  v=reconcileStockRead(v,{p:after,[skuStockKey("SKU")]:after},{},scope);expect(availableStock(p,v,scope)).toBe(after);
  v=reconcileStockRead(v,{p:start+1,[skuStockKey("SKU")]:start+1},{},scope);expect(availableStock(p,v,scope)).toBe(start+1);
 }
});
it("keeps the last stock reduction through offline restart until a full read succeeds",()=>{
 const values=new Map<string,string>();
 vi.stubGlobal("localStorage",{getItem:(key:string)=>values.get(key),setItem:(key:string,value:string)=>values.set(key,value)});
 try{
  cacheScopedStock({...emptyStockView(scope),stock:{p:9},caps:{p:0}});
  const offline=readScopedStock(scope);
  expect(availableStock(p,offline,scope)).toBe(0);
  expect(readScopedStock("shop/other").caps).toEqual({});
  const restocked=reconcileStockRead(offline,{p:11},{},scope);
  cacheScopedStock(restocked);
  expect(availableStock(p,readScopedStock(scope),scope)).toBe(11);
 }finally{vi.unstubAllGlobals();}
});
