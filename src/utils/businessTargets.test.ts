import {describe,it,expect} from "vitest";
import {readTargets,saveTarget,targetPeriod,targetProgress} from "./businessTargets";
describe("monthly owner goals",()=>{
 it("uses full calendar periods with leap days and caps the current period at today",()=>{expect(targetPeriod("2024-02","2024-03-01")).toEqual({from:"2024-02-01",to:"2024-02-29",active:true,totalDays:29});expect(targetPeriod("2026-12","2026-12-10").to).toBe("2026-12-10");expect(targetPeriod("2027-01","2026-12-10").active).toBe(false);});
 it("keeps loss and uncapped overachievement visible",()=>{expect(targetProgress(100,-20)).toEqual({target:100,actual:-20,remaining:120,percent:-20});expect(targetProgress(100,120).percent).toBe(120);expect(targetProgress(0,1).percent).toBeNull();});
 it("persists per-account, replaces only the selected month and rejects invalid money",()=>{const m=new Map<string,string>(),s={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v);}};const t={month:"2026-12",turnover:100,profit:10,collections:20};saveTarget("A",t,s);saveTarget("A",{...t,month:"2026-11"},s);saveTarget("A",{...t,turnover:200},s);expect(readTargets("A",s)).toHaveLength(2);expect(readTargets("A",s)[0].turnover).toBe(200);expect(readTargets("B",s)).toEqual([]);expect(()=>saveTarget("A",{...t,profit:-1},s)).toThrow();});
});
