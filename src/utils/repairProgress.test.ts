import {it,expect} from "vitest";
import type {RepairJob} from "../types";
import {appendRepairStatus} from "./repairProgress";
it("records real transitions without inventing legacy history",()=>{const j={status:"Received"} as RepairJob;const at="2026-12-08T12:00:00Z";expect(appendRepairStatus(j,"Received",at)).toBeUndefined();expect(appendRepairStatus(j,"Ready",at)).toEqual([{from:"Received",to:"Ready",at}]);expect(appendRepairStatus(j,"Ready","invalid")).toBeUndefined();});
