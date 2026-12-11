import {describe,it,expect} from "vitest";
import {estimateToCart} from "./estimateToCart";
import type {EstimateDocument} from "./estimateDocument";
import type {Product} from "../types";
import {readEstimates,saveEstimate,cancelEstimate} from "../services/estimateHistory";
const d:EstimateDocument={id:"EST-1",kind:"Quotation",issued:"2026-12-10",validUntil:"2026-12-17",customer:"A",notes:"",lines:[{productId:"p",name:"Cable",quantity:2,price:100,discount:0}]};
const p={id:"p",name:"Cable",stock:3,purchasePrice:50,sellingPrice:100,category:"Accessories"} as Product;
describe("estimate lifecycle",()=>{
 it("loads only a validated draft without mutating catalogue",()=>{expect(estimateToCart(d,[p],x=>x.stock,"2026-12-10")[0]).toMatchObject({productId:"p",qty:2,price:100});expect(p.stock).toBe(3);});
 it("rejects expired, missing, pending, stale-price, duplicate and unavailable lines",()=>{expect(()=>estimateToCart(d,[p],()=>1,"2026-12-10")).toThrow();expect(()=>estimateToCart(d,[p],()=>3,"2026-12-18")).toThrow();expect(()=>estimateToCart(d,[{...p,pendingCost:true}],()=>3,"2026-12-10")).toThrow();expect(()=>estimateToCart(d,[{...p,sellingPrice:101}],()=>3,"2026-12-10")).toThrow();expect(()=>estimateToCart({...d,lines:[...d.lines,...d.lines]},[p],()=>3,"2026-12-10")).toThrow();});
 it("isolates accounts, prevents editing a saved reference and retains cancelled history",()=>{const m=new Map<string,string>(),storage={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}};saveEstimate("owner-A",d,storage);expect(readEstimates("owner-B",storage)).toEqual([]);expect(()=>saveEstimate("owner-A",d,storage)).toThrow();cancelEstimate("owner-A",d.id,storage);expect(readEstimates("owner-A",storage)[0].state).toBe("cancelled");expect(()=>readEstimates("",storage)).toThrow();});
});
