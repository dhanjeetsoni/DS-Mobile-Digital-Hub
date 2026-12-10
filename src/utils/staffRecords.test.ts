import {describe,it,expect} from "vitest";
import type {StaffAttendanceRecord,StaffIncentiveRecord} from "../types";
import {optionalCash,closeAttendance,canStartShift,staffPerformanceGross,settleIncentives} from "./staffRecords";
const r={id:"a",staffId:"u",staffName:"A",date:"2026-12-10",status:"Present",inTime:"09:00"} as StaffAttendanceRecord;
describe("staff record guards",()=>{
 it("preserves zero cash and rejects malformed amounts",()=>{expect(optionalCash("0")).toBe(0);expect(optionalCash("")).toBeUndefined();for(const s of ["-1","NaN","1.234","1e3"])expect(()=>optionalCash(s)).toThrow();});
 it("records the actual handover input and blocks a repeated close",()=>{const next=closeAttendance([r],"a","123.45","18:00","checked");expect(next[0].gallaClosingHandover).toBe(123.45);expect(()=>closeAttendance(next,"a","0","18:01","")).toThrow();});
 it("blocks an unresolved prior shift and same-day leave",()=>{expect(canStartShift([r],"u","A","2026-12-11")).toBe(false);expect(canStartShift([{...r,outTime:"18:00",status:"Leave"}],"u","A",r.date)).toBe(false);expect(canStartShift([{...r,voidedAt:"2026-12-10T18:00:00Z"}],"u","A",r.date)).toBe(true);});
 it("uses server-attributed amounts and refuses ambiguous staff names",()=>{const a={staff_id:"a",staff_name:"A",total_sales:"100.50"},b={staff_id:"b",staff_name:"B",total_sales:20};expect(staffPerformanceGross([a,b],"A")).toBe(100.5);expect(staffPerformanceGross([a,b])).toBe(120.5);expect(staffPerformanceGross([a,{...b,staff_name:"A"}],"A")).toBeNull();expect(staffPerformanceGross([a,a])).toBeNull();});
 it("settles only exact selected pending records once",()=>{const a={id:"i",status:"Pending",incentiveEarned:20} as StaffIncentiveRecord;const b={...a,id:"b"};const next=settleIncentives([a,b],["i"],"2026-12-10T10:00:00Z","receipt 123");expect(next[0].status).toBe("Paid Out");expect(next[1].status).toBe("Pending");expect(()=>settleIncentives(next,["i"],"x","receipt")).toThrow();});
});
it("retains the opening note and distinguishes staff handover from owner confirmation",()=>{
 const opening={...r,notes:"Opening counted",verifiedByOwner:true};
 const [closed]=closeAttendance([opening],"a","","10:15","drawer checked");
 expect(closed).toMatchObject({notes:opening.notes,staffHandoverNote:"drawer checked",verifiedByOwner:false});
 expect(closed.gallaClosingHandover).toBeUndefined();
 expect(()=>closeAttendance([opening],"a","0","08:59","")).toThrow();
 expect(closeAttendance([opening],"a","0","10:15","",true)[0].verifiedByOwner).toBe(true);
});
