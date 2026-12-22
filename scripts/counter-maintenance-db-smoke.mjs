import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";

const db=new PGlite();
const owner="00000000-0000-4000-8000-000000000001",staff="00000000-0000-4000-8000-000000000002";
const store="00000000-0000-4000-8000-000000000003",product="00000000-0000-4000-8000-000000000004";
const sale="00000000-0000-4000-8000-000000000005",writeOff="00000000-0000-4000-8000-000000000006";
const phone="00000000-0000-4000-8000-000000000007",phoneDamage="00000000-0000-4000-8000-000000000008";
const migration=async name=>db.exec(await readFile(new URL("../supabase/migrations/"+name,import.meta.url),"utf8"));
const sql=(query,params=[])=>db.query(query,params);
const scalar=async(query,params=[])=> (await sql(query,params)).rows[0]?.result;
const actor=async id=>{await db.exec("reset role");await sql("select set_config('test.actor',$1,false)",[id]);await db.exec("set role authenticated");};
const amount=async id=>Number(await scalar("select stock_qty as result from public.products where id=$1",[id]));
const write=(id,key,qty,expected,imei=null)=>scalar("select public.record_stock_damage($1,$2,$3,$4,$5,'Display damage','QA only',$6) result",[store,id,expected,qty,imei,key]);
const assertStock=async (id,qty)=>{await db.exec("reset role");assert.equal(await amount(id),qty);};
try{
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema ds_recovery;
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
    create function public.current_account_allowed() returns boolean language sql stable as $$select true$$;
    create table public.profiles(id uuid,store_id uuid,role text);
    create table public.store_state(store_id uuid primary key,state jsonb,version bigint);
    create table public.products(id uuid primary key,store_id uuid,client_id text,model text,sku text,brand text,category text,
      photo text,cost_price numeric,selling_price numeric,min_stock numeric,is_mobile_phone boolean,review_status text,
      stock_qty numeric check(stock_qty>=0),pending_cost boolean,created_at timestamptz default now(),updated_at timestamptz default now());
    create table public.stock_batches(id uuid primary key default gen_random_uuid(),store_id uuid,product_id uuid,qty numeric,
      remaining_qty numeric check(remaining_qty>=0 and remaining_qty<=qty),purchase_price numeric,source text,ref text,created_at timestamptz default now());
    create table public.stock_movements(store_id uuid,product_id uuid,movement_type text,quantity numeric,reference text,
      created_by uuid,idempotency_key text,unique(store_id,idempotency_key));
    create table public.sales(id uuid primary key,store_id uuid,invoice_no text,idempotency_key text,status text,total numeric,
      amount_paid numeric,due_amount numeric,payment_method text,finance_loan_amount numeric,created_at timestamptz default now());
    create table public.sale_items(id uuid primary key default gen_random_uuid(),sale_id uuid,product_id uuid,quantity numeric,cost_price numeric,service_name text);
    create table public.returns(sale_id uuid);
    create table public.exchanges(sale_id uuid);
    create table public.warranty_claims(sale_id uuid);
    create table public.return_approval_requests(sale_id uuid,status text);
    create table public.audit_logs(store_id uuid,user_id uuid,action text,details jsonb);
    create table ds_recovery.sale_imei_reservations(store_id uuid,imei text,released_at timestamptz);
    create function public.save_store_state(p_state jsonb,p_expected_version bigint) returns bigint language sql as $$
      update public.store_state set state=p_state,version=version+1 where version=p_expected_version
       and store_id=(select store_id from public.profiles where id=auth.uid()) returning version;
    $$;
    create function ds_recovery.strip_private_costs(p jsonb) returns jsonb language sql as $$select p$$;
    create function public.project_staff_state(p jsonb) returns jsonb language plpgsql as $$
    declare v_state jsonb:=p;
    begin
      return ds_recovery.strip_private_costs(v_state);
    end $$;
    create function public.save_store_state_for_user(p jsonb,p_expected_version bigint) returns jsonb language plpgsql security definer as $$
    declare v_current jsonb; v_state jsonb:=p; shop uuid;
    begin
      select store_id into shop from public.profiles where id=auth.uid() and role='staff';
      select state into v_current from public.store_state where store_id=shop for update;
      if p_expected_version is null then
        raise exception 'No version';
      end if;
      update public.store_state set state=v_state,version=version+1 where store_id=shop and version=p_expected_version;
      return v_state;
    end $$;
  `);
  await migration("20261125065716_atomic_invoice_correction_and_cancellation.sql");
  await migration("20261222043641_counter_returns_and_damaged_stock.sql");
  await sql("insert into public.profiles values($1,$3,'owner'),($2,$3,'staff')",[owner,staff,store]);
  await sql("insert into public.products(id,store_id,client_id,model,sku,stock_qty,pending_cost,review_status) values ($1,$3,'glass','QA Glass','G1',5,false,'live'),($2,$3,'phone','QA Phone','P1',2,false,'live')",[product,phone,store]);
  await sql("insert into public.stock_batches(store_id,product_id,qty,remaining_qty,purchase_price,created_at) values ($1,$2,2,2,15.50,now()-interval '1 day'),($1,$2,3,3,20,now()),($1,$3,1,1,800,now()-interval '1 day'),($1,$3,1,1,1000,now())",[store,product,phone]);
  const imei="490154203237518",other="490154203237526";
  const imeis=[{imei1:imei,status:"In Stock",productId:"phone",costPrice:1000},{imei1:other,status:"In Stock",productId:"phone",costPrice:800}];
  const initial={products:[{id:"glass",stock:5},{id:"phone",stock:2,units:imeis}],imeiRegistry:imeis,stockBatches:[],stockAdjustments:[],sales:[{invoiceNo:"QA-1",status:"Paid"}]};
  await sql("insert into public.store_state values($1,$2,1)",[store,JSON.stringify(initial)]);
  await sql("insert into public.sales(id,store_id,invoice_no,status,total,amount_paid,due_amount,payment_method) values($1,$2,'QA-1','Paid',100,100,0,'Cash')",[sale,store]);
  await sql("insert into public.sale_items(sale_id,product_id,quantity,cost_price) values($1,$2,1,15.5),($1,null,1,0)",[sale,product]);
  await sql("update public.sale_items set service_name='Data transfer' where product_id is null");
  await actor(staff);
  await assert.rejects(()=>write("glass",writeOff,3,5),/Owner access required/);
  await actor(owner);
  const damaged=await write("glass",writeOff,3,5);
  assert.equal(damaged.entry.costAmount,51);
  assert.deepEqual(damaged.entry.batchConsumption.map(lot=>[lot.qty,lot.purchasePrice]),[[2,15.5],[1,20]]);
  assert.deepEqual(await write("glass",writeOff,3,5),damaged);
  await assert.rejects(()=>write("glass",writeOff,2,5),/reference already used/);
  await assertStock(product,2);

  await actor(owner);
  await assert.rejects(()=>write("phone",phoneDamage,1,2),/Select the damaged IMEI/);
  const phoneRecord=await write("phone",phoneDamage,1,2,imei);
  assert.equal(phoneRecord.entry.costAmount,1000);
  await assertStock(phone,1);
  const state=await scalar("select state result from public.store_state");
  assert.equal(state.products.find(p=>p.id==="phone").units[0].status,"Damaged");
  assert.equal(state.imeiRegistry[0].status,"Damaged");
  assert.equal(state.stockBatches.find(b=>b.productId==="phone").purchasePrice,800);
  const projected=await scalar("select public.project_staff_state(state) result from public.store_state");
  assert.deepEqual(projected.stockAdjustments,[]);
  await actor(staff);
  await sql("select public.save_store_state_for_user($1,$2)",[JSON.stringify(projected),phoneRecord.version]);
  await db.exec("reset role");
  const merged=await scalar("select state result from public.store_state");
  assert.equal(merged.stockAdjustments.length,2);

  const date=await scalar("select ((now() at time zone 'Asia/Kolkata')::date)::text result");
  const cancel=async refund=>scalar("select public.commit_invoice_correction($1,'QA-1',null,'cancel','Customer returned item',$2,$3) result",
    [store,JSON.stringify({...merged,sales:[{invoiceNo:"QA-1",status:"Cancelled",cancelRefund:{date,amount:refund,method:"Cash"}}]}),Number(phoneRecord.version)+1]);
  await actor(owner);
  await assert.rejects(()=>cancel(99),/refund does not match/);
  await assertStock(product,2);
  await actor(owner);
  assert.equal(Number(await cancel(100)),Number(phoneRecord.version)+2);
  await assertStock(product,3);
  assert.equal(await scalar("select status result from public.sales"),"Cancelled");
  assert.equal(Number(await scalar("select count(*) result from public.stock_movements where movement_type='sale_cancel'")),1);
  await actor(owner);
  await assert.rejects(()=>cancel(100),/VERSION_CONFLICT|already cancelled/);
  await assertStock(product,3);
  console.log("PASS refill stock on full invoice return, refund validation, damage FIFO and IMEI cost, staff isolation, and repeat safety.");
}catch(error){
  console.error(error.message, error.detail||"",error.where||"",error.position||"");
  process.exitCode=1;
}finally{
  await db.close();
}
