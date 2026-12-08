import type {RepairJob} from "../types";
export const REPAIR_STAGES:readonly RepairJob["status"][]=["Received","In Progress","Ready","Delivered","Cancelled / Returned"];
export function appendRepairStatus(job:RepairJob,next:RepairJob["status"],at:string):RepairJob["statusHistory"]{
 if(!REPAIR_STAGES.includes(next)||job.status===next||!Number.isFinite(Date.parse(at)))return job.statusHistory;
 return [...(job.statusHistory||[]),{from:job.status,to:next,at}];
}
