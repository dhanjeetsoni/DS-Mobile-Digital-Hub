import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// In-memory PostgreSQL with minimal fixtures for services outside the purchase RPCs.
const db=new PGlite();
const owner='00000000-0000-4000-8000-000000000001',staff='00000000-0000-4000-8000-000000000002';
const store='00000000-0000-4000-8000-000000000003',product='00000000-0000-4000-8000-000000000004';
const sql=async (q,p=[])=>db.query(q,p);
const scalar=async (q,p=[])=> (await sql(q,p)).rows[0]?.result;
const migration=async path=>db.exec(await readFile(new URL('../supabase/migrations/'+path,import.meta.url),'utf8'));
try {
 await db.exec(`
 create role anon; create role authenticated;
 create schema auth; create schema storage;
 create function auth.uid() returns uuid language sql stable as 'select current_setting(''test.actor'')::uuid';
 create table public.stores(id uuid primary key);
 create table public.profiles(id uuid primary key,store_id uuid,role text,access_enabled boolean);
 create function public.current_account_allowed() returns boolean language sql stable security definer set search_path='' as
 'select coalesce((select p.access_enabled from public.profiles p where p.id=auth.uid()),false)';
 create table public.store_state(store_id uuid primary key,state jsonb,version bigint default 1);
 create function public.save_store_state(p_state jsonb,p_expected_version bigint) returns bigint language sql security definer as \$func\$
 update public.store_state set state=p_state,version=version+1 where version=p_expected_version
 and store_id=(select store_id from public.profiles where id=auth.uid()) returning version
 \$func\$;
 create table public.products(
 id uuid primary key,store_id uuid,client_id text,sku text,model text,brand text,category text,photo text,photos jsonb,
 cost_price numeric,selling_price numeric,confidential_price numeric,mrp numeric,pending_cost boolean,stock_qty numeric,min_stock numeric,
 supplier text,review_status text,is_mobile_phone boolean default false,barcode text,warranty_enabled boolean default false,warranty_months integer default 0,
 require_customer_details boolean default false,notes text,compatible_models jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
 create table public.purchases(id uuid primary key,store_id uuid,supplier text,supplier_id uuid,invoice_ref text,notes text,payment_status text,total numeric,created_by uuid);
 create table public.purchase_items(id uuid default gen_random_uuid() primary key,purchase_id uuid,product_id uuid,quantity numeric,purchase_price numeric);
 create table public.stock_batches(id uuid default gen_random_uuid() primary key,store_id uuid,product_id uuid,qty numeric,remaining_qty numeric,purchase_price numeric,source text,ref text,created_at timestamptz default now());
 create table public.stock_movements(store_id uuid,product_id uuid,movement_type text,quantity numeric,reference text,created_by uuid);
 create table public.suppliers(id uuid primary key,store_id uuid,client_id text,name text,category text,opening_payable numeric,created_by uuid);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit numeric,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema storage to authenticated;
 grant select,insert,delete on storage.objects to authenticated;
 `);
 for(const file of [
  '20260830071314_purchase_ui_atomic_normalized_v17.sql',
  '20261209143543_owner_purchase_bill_verification_queue.sql',
  '20261209161520_private_purchase_bill_original_archive.sql',
  '20261210162727_purchase_bill_pdf_originals.sql',
  '20261215134000_resumable_purchase_bill_discard.sql',
  '20261215134100_purchase_bill_stock_units_and_paise.sql',
 ])await migration(file);

 await sql('insert into public.stores values($1)',[store]);
 await sql("insert into public.profiles values ($1,$3,'owner',true),($2,$3,'staff',true)",[owner,staff,store]);
 await sql("insert into public.store_state(store_id,state) values($1,'{}')",[store]);
 await sql("insert into public.products(id,store_id,client_id,sku,model,brand,category,selling_price,cost_price,stock_qty,review_status) values($1,$2,'SKU-A','SKUA','Cable','QA','Cable',200,5,0,'live')",[product,store]);
 await sql("select set_config('test.actor',$1,false)",[owner]);
 await db.exec('set role authenticated');
 const line={id:'demo',name:'Cable',brand:'QA',category:'Cable',existingId:'SKU-A',verified:true,serialized:false,quantity:6,printedUnit:'DOZ',landedCost:120,sellingPrice:200};
 const bill={supplier:'Supplier',invoiceRef:'DOZ-1',invoiceDate:'2026-12-11',billTotal:720,payment:'Paid Cash',reviewed:true,lines:[line]};
 const save=(digest,payload,id=null,revision=null)=>scalar('select public.save_purchase_bill_review($1,$2,$3,$4) result',[id,revision,digest,JSON.stringify(payload)]);
 const post=draft=>scalar('select public.post_purchase_bill_review($1,$2) result',[draft.id,draft.revision]);
 const request=draft=>scalar('select public.request_purchase_bill_discard($1,$2) result',[draft.id,draft.revision]);
 const discard=draft=>scalar('select public.discard_purchase_bill_review($1,$2) result',[draft.id,draft.revision]);

 const a=await save('a'.repeat(64),bill);
 await assert.rejects(()=>post(a),/Verify stock units per billed unit/);
 const b=await save(a.hash,{...bill,lines:[{...line,unitsPerBillUnit:12}]},a.id,a.revision);
 const result=await post(b);
 assert.equal(result.total,720);
 assert.deepEqual(await post(b),{purchaseId:result.purchaseId,alreadyPosted:true});
 const round=await save('b'.repeat(64),{...bill,invoiceRef:'ROUND-1',billTotal:298,lines:[{...line,printedUnit:'PCS',quantity:3,landedLineTotal:298,landedCost:null}]});
 assert.equal((await post(round)).total,298);
 await db.exec('reset role');
 assert.equal(Number(await scalar('select stock_qty result from products where id=$1',[product])),75);
 const prices=(await sql("select qty::integer, purchase_price::text as price from stock_batches order by qty")).rows;
 assert.deepEqual(prices.map(x=>[x.qty,Number(x.price)]),[[1,99.34],[2,99.33],[72,10]]);
 const snapshot=await scalar('select state result from store_state where store_id=$1',[store]);
 assert.equal(snapshot.stockBatches.length,3);
 assert.equal(new Set(snapshot.stockBatches.map(x=>x.id)).size,3);
 assert.equal(snapshot.purchases.reduce((s,x)=>s+Math.round(x.total*100),0),101800);
 console.log('PASS actual purchase RPC: explicit pack mapping, 72 pieces, split FIFO costs, paise totals, snapshot and idempotent retry');

 await db.exec('set role authenticated');
 const c=await save('c'.repeat(64),{...bill,invoiceRef:'DELETE-1'});
 const path=store+'/'+c.id+'/'+c.hash;
 await sql("insert into storage.objects(bucket_id,name) values('purchase-bill-originals',$1)",[path]);
 await assert.rejects(()=>request({...c,revision:c.revision+1}),/Draft changed/);
 assert.equal((await sql('delete from storage.objects where name=$1 returning id',[path])).rows.length,0);
 assert.equal((await sql('select id from storage.objects where name=$1',[path])).rows.length,1);
 const started=await request(c);
 assert.equal(started.discardPending,true);
 assert.equal((await request(c)).discardPending,true);
 await assert.rejects(()=>save(c.hash,bill,c.id,c.revision),/Deletion pending/);
 await assert.rejects(()=>post(c),/Deletion pending/);
 await assert.rejects(()=>discard(c),/original attachment is still present/);
 assert.equal((await sql('delete from storage.objects where name=$1 returning id',[path])).rows.length,1);
 const pending=await scalar('select public.get_purchase_bill_review($1) result',[c.id]);
 assert.equal(pending.discardPending,true);
 assert.equal(await discard(c),true);
 assert.equal(await discard(c),true);
 await assert.rejects(()=>scalar('select public.get_purchase_bill_review($1) result',[c.id]),/Draft not found/);
 await db.exec('reset role');
 await sql("select set_config('test.actor',$1,false)",[staff]);
 await db.exec('set role authenticated');
 await assert.rejects(()=>request(c),/Owner-level access required/);
 console.log('PASS actual purchase RPC and archive rules: stale delete preserves archive, pending is resumable, final retry is idempotent');
}finally{
 await db.close();
}
