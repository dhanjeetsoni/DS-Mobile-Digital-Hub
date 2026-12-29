import {describe,it,expect} from "vitest";
import {baseLayout,gridSheets,documentSheets,parsePages,makeBill,addBill,initialStore,confirmJob,daily,due,collect,isoDay,paperDimensions,validateStore,uid,type Job} from "./model";
describe("physical layout",()=>{
 it("fits 4 passport photos on 4×6 with exact dimensions and spreads eight across two sheets",()=>{const l={...baseLayout,paper:"4×6"};const pages=gridSheets(Array(8).fill(0),l);expect(pages.flat()).toHaveLength(8);const [w,h]=paperDimensions(l);for(const p of pages.flat()){expect(p.x+p.w).toBeLessThanOrEqual(w-l.margin+1e-7);expect(p.y+p.h).toBeLessThanOrEqual(h-l.margin+1e-7);expect([p.w,p.h]).toEqual([35,45]);}});
 it("handles two precise ID sides, offset and impossible layout",()=>{const s=gridSheets([0,1],{...baseLayout,photoWidth:85.6,photoHeight:53.98,x:3,y:5});expect(s[0][0]).toMatchObject({x:8,y:10,w:85.6,h:53.98});expect(()=>gridSheets([0],{...baseLayout,photoWidth:400})).toThrow();});
 it("parses selective pages and n-up",()=>{expect(parsePages("1,3,5-7",7)).toEqual([0,2,4,5,6]);expect(()=>parsePages("0,9",7)).toThrow();expect(documentSheets([0,1,2,3,4],{...baseLayout,nup:4}).map(p=>p.length)).toEqual([4,1]);});
});
describe("independent ledger",()=>{
 const job:Job={id:uid(),at:new Date().toISOString(),title:"Synthetic job",pages:2,paper:"A4",sheets:1,copies:1,status:"queued",stockUsed:false,ink:2};
 const line={name:"Colour print",qty:2,price:1500,cost:400};
 it("does not deduct or bill before confirmation, prevents double deduction and duplicate job bill",()=>{let s={...initialStore(),stock:{A4:10},ink:50,jobs:[job]};const b=makeBill("Owner","",[line],[{method:"Cash",amount:3000}],job.id);expect(()=>addBill(s,b)).toThrow();s=confirmJob(s,job.id) as typeof s;expect(s.stock.A4).toBe(9);expect(s.ink).toBe(48);expect(()=>confirmJob(s,job.id)).toThrow();s=addBill(s,b) as typeof s;expect(()=>addBill(s,{...b,id:uid()})).toThrow();expect(daily(s,isoDay()).profit).toBe(2200);});
 it("tracks mixed payment, outstanding collection and full refund without undoing physical costs",()=>{let s={...initialStore(),jobs:[job]};s=confirmJob(s,job.id);const b=makeBill("Owner","QA",[line],[{method:"Cash",amount:1000},{method:"Khata",amount:2000}],job.id);s=addBill(s,b);s=collect(s,b.id,"UPI",500);expect(due(s,b)).toBe(1500);expect(daily(s,isoDay()).paid.UPI).toBe(500);expect(()=>collect(s,b.id,"Cash",2000)).toThrow();s={...s,bills:[{...b,voidAt:new Date().toISOString()}]};const d=daily(s,isoDay());expect(d.total).toBe(0);expect(d.cash).toBe(0);expect(d.profit).toBe(-800);expect(d.paid.UPI).toBe(0);});
 it("rejects invalid payments and corrupt backups",()=>{expect(()=>makeBill("Staff","",[line],[{method:"Cash",amount:1000}])).toThrow();expect(()=>validateStore({schema:1,bills:[]})).toThrow();});
});
