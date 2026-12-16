import {it,expect} from "vitest";
import type {RepairJob} from "../types";
import {appendRepairStatus,completeRepairDelivery,repairDeliveryError,repairMoneyValid,editRepairEstimate,matchesRepairQuery} from "./repairProgress";
it("records real transitions without inventing legacy history",()=>{const j={status:"Received"} as RepairJob;const at="2026-12-08T12:00:00Z";expect(appendRepairStatus(j,"Received",at)).toBeUndefined();expect(appendRepairStatus(j,"Ready",at)).toEqual([{from:"Received",to:"Ready",at}]);expect(appendRepairStatus(j,"Ready","invalid")).toBeUndefined();});

const job={id:"j",status:"Ready",advance:100,estCost:500,partsCostTotal:80,otherCost:20} as RepairJob;
it("finds repair jobs by formatted phone, IMEI suffix and normal text",()=>{
 const row={...job,jobNo:"REP-123",customerName:"Demo Customer",phone:"+91 (99123) 12345",imei:"490154203237518"};
 for(const query of ["REP-123","customer","99123-12345","37518"])expect(matchesRepairQuery(row,query)).toBe(true);
 expect(matchesRepairQuery(row,"43518")).toBe(false);
});
it("records actual UPI balance and final margin without modifying original ticket",()=>{const next=completeRepairDelivery(job,450,"UPI","2026-12-09","2026-12-09T12:00:00Z","paid");expect(next.finalCharge).toBe(450);expect(next.deliveryPaymentMethod).toBe("UPI");expect(next.laborProfit).toBe(350);expect(job.status).toBe("Ready");expect(repairDeliveryError(next,450,"UPI")).not.toBeNull();});
it("requires actual mode for positive balance; fully prepaid ticket needs no invented payment",()=>{expect(repairDeliveryError(job,450,"")).not.toBeNull();expect(repairDeliveryError(job,50,"Cash")).not.toBeNull();expect(repairMoneyValid(1.001)).toBe(false);expect(completeRepairDelivery(job,100,"","2026-12-09","2026-12-09T12:00:00Z","").deliveryPaymentMethod).toBeUndefined();});
it("rejects impossible or backdated delivery dates",()=>{
 for(const date of ["2026-02-30","2026-12-01"])expect(()=>completeRepairDelivery({...job,receivedDate:"2026-12-08"},450,"UPI",date,"2026-12-09T12:00:00Z","")).toThrow();
});

it("retains estimated losses and prevents repricing a delivered ticket",()=>{
 const at="2026-12-10T08:00:00Z";
 const edited=editRepairEstimate(job,80.50,20,at);
 expect(edited.laborProfit).toBe(-19.50);
 expect(job.estCost).toBe(500);
 for(const n of [-1,Infinity,1.001])expect(()=>editRepairEstimate(job,n,0,at)).toThrow();
 const closed=completeRepairDelivery(job,200,"Cash","2026-12-10",at,"");
 expect(()=>editRepairEstimate(closed,900,0,at)).toThrow(/closed/);
});
