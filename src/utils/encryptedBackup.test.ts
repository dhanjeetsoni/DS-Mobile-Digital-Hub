import {describe,it,expect} from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {encryptCheckpoint,decryptCheckpoint,validateCheckpoint,validBackupPassword,verifyCheckpoint} from "./encryptedBackup";
const password="test passphrase only 123";
const payload={store_state:[{state:{settings:{shopName:"PRIVATE_TEST_SHOP"}}}],sales:[],sale_items:[],products:[],accounting_events:[]};
const metadata={storeId:"test-store",backupId:"test-id",exportedAt:"2026-11-27T00:00:00Z",counts:Object.fromEntries(Object.entries(payload).map(([k,v])=>[k,v.length]))};
const fixture={...metadata,format:"dsmdh-business-v1",sha256:"a".repeat(64),payload};
it("preserves exact database numbers and rejects a checkpoint with a mismatched SHA-256",async()=>{
 const payloadText=JSON.stringify(payload).replace('"sales":[]','"sales":[{"total":49.7500,"journalId":9007199254740993}]');
 const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payloadText))),n=>n.toString(16).padStart(2,"0")).join("");
 const exact={...metadata,format:"dsmdh-business-v2",formatVersion:3,counts:{...fixture.counts,sales:1},payloadText,sha256};
 expect((await decryptCheckpoint(await encryptCheckpoint(exact,password),password)).payloadText).toBe(payloadText);
 await expect(verifyCheckpoint({...exact,payloadText:JSON.stringify(JSON.parse(payloadText))})).rejects.toThrow("checksum mismatch");
},20000);

it("restores a representative encrypted checkpoint into an isolated PostgreSQL database",async()=>{
 const payloadText=`{
  "store_state":[{"store_id":"test-store","version":17}],
  "sales":[{"id":"sale-1","total":237.50}],
  "sale_items":[{"sale_id":"sale-1","product_id":"product-1","quantity":2}],
  "products":[{"id":"product-1","stock_qty":72}],
  "stock_batches":[{"product_id":"product-1","remaining_qty":72,"purchase_price":10.00}],
  "accounting_events":[{"id":9007199254740993,"sale_id":"sale-1","amount":237.50}]
 }`;
 const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(payloadText)));
 const sha256=Array.from(digest,byte=>byte.toString(16).padStart(2,"0")).join("");
 const checkpoint={...metadata,format:"dsmdh-business-v2",formatVersion:3,counts:{
  store_state:1,sales:1,sale_items:1,products:1,stock_batches:1,accounting_events:1,
 },sha256,payloadText};
 const restored=await decryptCheckpoint(await encryptCheckpoint(checkpoint,password),password);
 expect(restored.formatVersion).toBe(3);
 const isolated=new PGlite();
 try {
  await isolated.exec(`
   create table store_state (store_id text primary key, version bigint not null);
   create table sales (id text primary key, total numeric(12,2) not null);
   create table products (id text primary key, stock_qty integer not null);
   create table sale_items (sale_id text references sales, product_id text references products, quantity integer not null);
   create table stock_batches (product_id text references products, remaining_qty integer not null, purchase_price numeric(12,2) not null);
   create table accounting_events (id bigint primary key, sale_id text references sales, amount numeric(12,2) not null);
  `);
  const relations=["store_state","sales","products","sale_items","stock_batches","accounting_events"] as const;
  await isolated.transaction(async transaction=>{
   for(const relation of relations){
    await transaction.query(`insert into ${relation} select * from jsonb_populate_recordset(null::${relation}, $1::jsonb->'${relation}')`,[restored.payloadText]);
    const result=await transaction.query(`select count(*)::integer as count from ${relation}`);
    expect(result.rows).toEqual([{count:checkpoint.counts[relation]}]);
   }
  });
  const figures=await isolated.query(`
   select (select version::integer from store_state) as version,
    (select id::text from accounting_events) as journal_id,
    (select sum(amount)::text from accounting_events) as ledger_total,
    (select sum(total)::text from sales) as sale_total,
    (select sum(remaining_qty)::integer from stock_batches) as stock,
    (select sum(remaining_qty*purchase_price)::text from stock_batches) as stock_value
  `);
  expect(figures.rows).toEqual([{version:17,journal_id:"9007199254740993",ledger_total:"237.50",sale_total:"237.50",stock:72,stock_value:"720.00"}]);
 } finally {
  await isolated.close();
 }
},20000);
describe("encrypted checkpoint",()=>{it("roundtrips and keeps private content out of envelope",async()=>{const a=await encryptCheckpoint(fixture,password);expect(a).not.toContain("PRIVATE_TEST_SHOP");expect(await decryptCheckpoint(a,password)).toEqual(fixture);const b=await encryptCheckpoint(fixture,password);expect(a).not.toEqual(b);},20000);it("rejects wrong passwords and modified ciphertext",async()=>{const a=await encryptCheckpoint(fixture,password);await expect(decryptCheckpoint(a,"different password 456")).rejects.toThrow("Wrong passphrase");const e=JSON.parse(a);e.data=(e.data[0]==="A"?"B":"A")+e.data.slice(1);await expect(decryptCheckpoint(JSON.stringify(e),password)).rejects.toThrow("Wrong passphrase");},20000);it("rejects incomplete backup, wrong shop, weak password and altered KDF",async()=>{expect(()=>validateCheckpoint({...fixture,counts:{...fixture.counts,sales:1}})).toThrow();expect(()=>validateCheckpoint(fixture,"other")).toThrow();expect(validBackupPassword("short")).toBe(false);const a=await encryptCheckpoint(fixture,password);await expect(decryptCheckpoint(JSON.stringify({...JSON.parse(a),iterations:1}),password)).rejects.toThrow("Unsupported");},20000);});
