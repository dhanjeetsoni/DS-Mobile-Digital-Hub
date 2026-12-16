import {COUNTER_PAYMENT_METHODS, isCounterPaymentMethod} from "./counterValidation";
import {validDay} from "./businessPeriod";
import type {RepairJob} from "../types";
export const REPAIR_STAGES:readonly RepairJob["status"][]=["Received","In Progress","Ready","Delivered","Cancelled / Returned"];
export function matchesRepairQuery(job: RepairJob, query: string) {
 const term=query.trim().toLowerCase();
 if([job.jobNo,job.customerName,job.phone,job.imei,job.device,job.issue].join(" ").toLowerCase().includes(term))return true;
 const identifier=term.replace(/[\s()+-]/g,"");
 return /^\d{3,15}$/.test(identifier)&&[job.imei,job.phone].some(value=>value?.replace(/\D/g,"").includes(identifier));
}
export function appendRepairStatus(job:RepairJob,next:RepairJob["status"],at:string):RepairJob["statusHistory"]{
 if(!REPAIR_STAGES.includes(next)||job.status===next||!Number.isFinite(Date.parse(at)))return job.statusHistory;
 return [...(job.statusHistory||[]),{from:job.status,to:next,at}];
}

export const REPAIR_PAYMENT_METHODS=COUNTER_PAYMENT_METHODS;
export function repairMoneyValid(n:number){return Number.isFinite(n)&&n>=0&&n<=1e9&&Math.abs(n*100-Math.round(n*100))<1e-5;}
export const repairPaymentMethodValid=isCounterPaymentMethod;
export function repairDeliveryError(job:RepairJob,charge:number,method:string):string|null{
 if(job.status==="Delivered"||job.deliveredDate)return "Delivery already recorded. Do not collect payment twice.";
 if(job.status==="Cancelled / Returned")return "Reopen the cancelled repair before delivery.";
 if(!repairMoneyValid(charge)||!repairMoneyValid(job.advance)||charge<job.advance)return "Final charge must be valid and at least the advance. Refund adjustments require reconciliation.";
 if(Math.round((charge-job.advance)*100)>0&&!repairPaymentMethodValid(method))return "Choose the actual balance payment mode.";
 return null;
}
export function completeRepairDelivery(job:RepairJob,charge:number,method:string,date:string,at:string,notes:string):RepairJob{
 const error=repairDeliveryError(job,charge,method);if(error)throw Error(error);
 if(!validDay(date)||(job.receivedDate&&(!validDay(job.receivedDate)||date<job.receivedDate))||!Number.isFinite(Date.parse(at)))throw Error("Invalid delivery date.");
 return {...job,status:"Delivered",statusHistory:appendRepairStatus(job,"Delivered",at),deliveredDate:date,finalCharge:charge,deliveryPaymentMethod:Math.round((charge-job.advance)*100)>0?method:undefined,deliveryNotes:notes.trim(),laborProfit:Math.round((charge-(job.partsCostTotal||0)-(job.otherCost||0))*100)/100};
}

export function editRepairEstimate(job: RepairJob, estimate: number, otherCost: number, at: string): RepairJob {
 if (job.status === "Delivered" || job.deliveredDate) throw Error("Delivered ticket is financially closed.");
 if (!repairMoneyValid(estimate) || !repairMoneyValid(otherCost)) throw Error("Enter valid rupee amounts with at most two decimal places.");
 return {...job, estCost: estimate, otherCost, costEditedAt: at,
  laborProfit: Math.round((estimate - (job.partsCostTotal || 0) - otherCost) * 100) / 100};
}
