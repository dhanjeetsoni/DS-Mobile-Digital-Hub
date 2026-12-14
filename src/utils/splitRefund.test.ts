import {expect,it} from "vitest";
import type {ReturnItem,ReturnRecord,Sale} from "../types";
import {allocateRefund} from "./splitRefund";

const sale={id:"s1",status:"Paid",splitPayments:{cash:50,upi:50,card:0,credit:0}} as Sale;
const lines=[{refund:30.52},{refund:19.48}] as ReturnItem[];
const parts={cash:25,upi:25,card:0,upiRef:"Refund reference",cardRef:""};
it("allocates exact paise across returned lines and preserves digital references",()=>{
  const original=allocateRefund(sale,[],lines,parts);
  expect(original).toEqual([
    {cash:25,upi:5.52,card:0,upiRef:"Refund reference",cardRef:""},
    {cash:0,upi:19.48,card:0,upiRef:"Refund reference",cardRef:""},
  ]);
  const prior=[{saleId:sale.id,items:lines.map((i,index)=>({...i,refundAllocation:original[index]}))}] as ReturnRecord[];
  expect(()=>allocateRefund(sale,prior,lines,{...parts,cash:25.01,upi:24.99})).toThrow(/original cash/);
  expect(()=>allocateRefund(sale,[],lines,{...parts,upiRef:""})).toThrow(/refund reference/);
  expect(()=>allocateRefund(sale,[],lines,{...parts,cash:24})).toThrow(/total/);
});
