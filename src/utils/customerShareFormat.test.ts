import {describe,it,expect} from "vitest";import {receiptText,repairText,validBearer,validResource,catalogWithConfirmedStock} from "../../supabase/functions/customer-share/format";
describe("customer share allowlist",()=>{it("does not expose identity, private costs or device unlock data",()=>{const r=receiptText("Shop",{invoice_no:"I1",status:"Paid",total:200,amount_paid:200,due_amount:0,customer_phone:"PRIVATE_PHONE",finance_net_receivable:15},[{products:{model:"Phone"},quantity:1,unit_price:200,cost_price:"PRIVATE_COST",imei:"PRIVATE_IMEI"}]);expect(r).toContain("Phone x 1");for(const v of ["PRIVATE_PHONE","PRIVATE_COST","PRIVATE_IMEI","finance_net_receivable"])expect(r).not.toContain(v);const j=repairText("Shop",{jobNo:"J1",status:"Ready",phone:"PRIVATE_PHONE",patternLock:"PRIVATE_LOCK",issue:"PRIVATE_ISSUE",imei:"PRIVATE_IMEI"});expect(j).toContain("Status: Ready");for(const v of ["PRIVATE_PHONE","PRIVATE_LOCK","PRIVATE_ISSUE","PRIVATE_IMEI"])expect(j).not.toContain(v);});it("validates opaque tokens and bounded resource identifiers",()=>{expect(validBearer("a".repeat(64))).toBe(true);expect(validBearer("abc")).toBe(false);expect(validResource("repair","J1")).toBe(true);expect(validResource("receipt","x".repeat(151))).toBe(false);});});
it("never advertises stale zero stock, unconfirmed inventory or duplicate rows", () => {
 const products=[
  {id:"old",sku:"SOLD",name:"Sold out",stock:5},
  {id:"fresh",sku:"FRESH",name:"Restocked",stock:0},
  {id:"fresh-copy",sku:"FRESH",name:"Duplicate",stock:9},
  {id:"not-synced",sku:"MISSING",name:"Only on device",stock:4},
  {id:"review",sku:"PENDING",name:"Awaiting review",stock:4,reviewStatus:"pending_review"}
 ];
 const stock=[
  {id:"server-old",client_id:"old",sku:"SOLD",stock_qty:0},
  {id:"server-fresh",client_id:"fresh",sku:"FRESH",stock_qty:3},
  {id:"server-review",client_id:"review",sku:"PENDING",stock_qty:4}
 ];
 expect(catalogWithConfirmedStock(products,stock).map(p=>[p.name,p.stock])).toEqual([["Restocked",3]]);
});
