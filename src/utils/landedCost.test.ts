import {describe,it,expect} from "vitest";
import {allocateLandedCost} from "./landedCost";
describe("landed cost planning",()=>{
 it("allocates additional charges in exact paise and supports uneven unit cents",()=>{const r=allocateLandedCost([{name:"A",qty:3,unitCost:10,weightGrams:1},{name:"B",qty:1,unitCost:10,weightGrams:1}],0.02,"quantity");expect(r.landedTotal).toBe(40.02);expect(r.lines[0]).toMatchObject({allocated:0.02,lowerUnitCost:10,higherUnitCost:10.01,higherUnits:2});expect(r.lines[1].allocated).toBe(0);});
 it("uses value or per-unit weight and preserves the total",()=>{const l=[{name:"A",qty:1,unitCost:10,weightGrams:100},{name:"B",qty:1,unitCost:30,weightGrams:100}];expect(allocateLandedCost(l,4,"value").lines.map(x=>x.allocated)).toEqual([1,3]);expect(allocateLandedCost(l,4,"weight").lines.map(x=>x.allocated)).toEqual([2,2]);});
 it("rejects missing weights and invalid amounts",()=>{const l=[{name:"A",qty:1,unitCost:10,weightGrams:0}];expect(()=>allocateLandedCost(l,1,"weight")).toThrow();expect(()=>allocateLandedCost(l,-1,"quantity")).toThrow();expect(()=>allocateLandedCost(l,0.001,"quantity")).toThrow();});
});
