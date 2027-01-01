import {describe,it,expect} from "vitest";
import type {Database,Sale} from "../types";
import {cancellationBalanceIssue,restoreCancelledSaleStock,cancellationIntent,confirmedCancellation,prepareCancellationState,sameCancellationTarget} from "./saleCancellation";
const fixture=()=>{
 const unit={id:"u",productId:"p",imei1:"123456789012345",status:"Sold",soldInvoiceNo:"S1",soldDate:"2026-11-26"};
 const db={products:[{id:"p",stock:0,isMobilePhone:true,units:[{...unit}]}],imeiRegistry:[{...unit}],stockBatches:[],returns:[],exchanges:[]} as unknown as Database;
 const sale={id:"s",invoiceNo:"S1",date:"2026-11-26",status:"Paid",items:[{productId:"p",qty:1,purchasePrice:200,cost:200,batchConsumption:[{batchId:"b",qty:1,purchasePrice:200}],selectedImeis:[unit.imei1]}]} as unknown as Sale;
 return {db,sale};
};
describe("sale cancellation stock integrity",()=>{
 it("restores only device assigned to invoice and clears stale sold metadata",()=>{const {db,sale}=fixture();restoreCancelledSaleStock(db,sale,"2026-11-27");expect(db.products[0].stock).toBe(1);expect(db.stockBatches[0].purchasePrice).toBe(200);expect(db.imeiRegistry![0].status).toBe("In Stock");expect(db.products[0].units![0].soldInvoiceNo).toBeUndefined();});
 it("rejects reassigned IMEI without stock mutation",()=>{const {db,sale}=fixture();db.imeiRegistry![0].soldInvoiceNo="S2";const before=structuredClone(db);expect(()=>restoreCancelledSaleStock(db,sale,"2026-11-27")).toThrow();expect(db).toEqual(before);});
 it("restores exact original FIFO cost layers",()=>{const {db,sale}=fixture();db.products[0].isMobilePhone=false;sale.items[0]={...sale.items[0],qty:3,cost:40,purchasePrice:13.33,selectedImeis:[],batchConsumption:[{batchId:"a",qty:2,purchasePrice:10},{batchId:"b",qty:1,purchasePrice:20}]};restoreCancelledSaleStock(db,sale,"2026-11-27");expect(db.stockBatches.map(x=>[x.qty,x.purchasePrice])).toEqual([[2,10],[1,20]]);});
 it("refuses returned items and invalid later line without partial mutation",()=>{const {db,sale}=fixture();sale.items.push({...sale.items[0],productId:"missing"});const before=structuredClone(db);expect(()=>restoreCancelledSaleStock(db,sale,"2026-11-27")).toThrow();expect(db).toEqual(before);sale.items.pop();sale.items[0].returnedQty=1;expect(()=>restoreCancelledSaleStock(db,sale,"2026-11-27")).toThrow();expect(db).toEqual(before);});
});

it("protects unrelated Khata balances when a repayment may cover the cancelled invoice",()=>{
 const {db,sale}=fixture();
 const customer={id:"c",name:"Customer",phone:"",createdAt:sale.date,totalDue:30,payments:[] as NonNullable<Database["customers"][number]["payments"]>};
 db.customers=[customer];
 const onCredit={...sale,customerId:"c",amountPaid:0,dueAmount:100};
 expect(cancellationBalanceIssue(db,onCredit)).toMatch(/Khata balance/);
 customer.totalDue=150;
 customer.payments=[{date:sale.date,amount:100,note:"Unallocated repayment"}];
 expect(cancellationBalanceIssue(db,onCredit)).toMatch(/allocation/);
 customer.payments[0].saleId="another-invoice";
 expect(cancellationBalanceIssue(db,onCredit)).toBeNull();
 expect(cancellationBalanceIssue(db,{...onCredit,amountPaid:100,dueAmount:0})).toBeNull();
});

describe("durable cancellation intent",()=>{
 const setup=()=>{
  const {db,sale}=fixture();
  Object.assign(sale,{invoiceNo:"OFF-local",syncOperationId:"sale-op",amountPaid:250,dueAmount:50,total:300,payment:"Cash",customerId:"customer"});
  db.products[0].units![0].soldInvoiceNo=sale.invoiceNo;
  db.imeiRegistry![0].soldInvoiceNo=sale.invoiceNo;
  db.customers=[{id:"customer",name:"Customer",phone:"",createdAt:sale.date,totalDue:150}];
  db.sales=[sale];
  const intent=cancellationIntent(sale,{operationId:"cancel-op",reason:"Refunded",refundMethod:"Cash",refundDate:"2026-11-27",requestedAt:"2026-11-27T00:00:00Z",requestedBy:"Owner"});
  return {db,sale,intent};
 };
 it("matches a canonical invoice after its original provisional sale posts",()=>{
  const {db,sale,intent}=setup();
  sale.invoiceNo="DSM-1";
  db.products[0].units![0].soldInvoiceNo=sale.invoiceNo;
  db.imeiRegistry![0].soldInvoiceNo=sale.invoiceNo;
  const before=structuredClone(db);
  const result=prepareCancellationState(db,intent,false);
  expect(result.state.products[0].stock).toBe(1);
  expect(result.state.customers[0].totalDue).toBe(100);
  expect(result.sale.cancelRefund).toEqual({date:"2026-11-27",amount:250,method:"Cash"});
  expect(confirmedCancellation(result.state,intent)).toBe(true);
  expect(prepareCancellationState(result.state,intent,false).alreadyApplied).toBe(true);
  expect(db).toEqual(before);
 });
 it("waits for the original sale without touching stock or Khata",()=>{
  const {db,intent}=setup();db.sales=[];
  const before=structuredClone(db);
  expect(()=>prepareCancellationState(db,intent,true)).toThrow("CANCELLATION_WAIT");
  expect(db).toEqual(before);
 });
 it("flags a changed payment or independently processed cancellation for review",()=>{
  const {db,sale,intent}=setup();
  sale.amountPaid=200;expect(()=>prepareCancellationState(db,intent,true)).toThrow("CANCELLATION_REVIEW_REQUIRED");
  sale.amountPaid=250;sale.status="Cancelled";sale.cancelOperationId="other-op";
  expect(confirmedCancellation(db,intent)).toBe(false);
  expect(()=>prepareCancellationState(db,intent,true)).toThrow("already cancelled separately");
 });
 it("does not confuse two provisional invoices with different operation ids",()=>{
  const {intent}=setup();
  expect(sameCancellationTarget(intent,{...intent,saleOperationId:"other-op"})).toBe(false);
 });
});
