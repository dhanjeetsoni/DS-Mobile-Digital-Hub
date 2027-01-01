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
    create schema auth; create schema ds_recovery; create schema ds_accounting;
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.actor')::uuid$$;
    create function public.current_account_allowed() returns boolean language sql stable as $$select true$$;
    create table public.profiles(id uuid,store_id uuid,role text,access_enabled boolean,access_mode text,access_expires_at timestamptz);
    create table public.store_state(store_id uuid primary key,state jsonb,version bigint,updated_at timestamptz,updated_by uuid);
    grant select on public.store_state to authenticated;
    create table public.products(id uuid primary key,store_id uuid,client_id text,model text,sku text,brand text,category text,
      photo text,cost_price numeric,selling_price numeric,confidential_price numeric,min_stock numeric,is_mobile_phone boolean,review_status text,
      stock_qty numeric check(stock_qty>=0),pending_cost boolean,created_at timestamptz default now(),updated_at timestamptz default now());
    create table public.stock_batches(id uuid primary key default gen_random_uuid(),store_id uuid,product_id uuid,qty numeric,
      remaining_qty numeric check(remaining_qty>=0 and remaining_qty<=qty),purchase_price numeric,source text,ref text,created_at timestamptz default now());
    create table public.stock_movements(store_id uuid,product_id uuid,movement_type text,quantity numeric,reference text,
      created_by uuid,idempotency_key text,unique(store_id,idempotency_key));
    create table public.sales(id uuid primary key,store_id uuid,invoice_no text,idempotency_key text,status text,total numeric,
      amount_paid numeric,due_amount numeric,payment_method text,finance_loan_amount numeric,finance_net_receivable numeric,customer_name text,customer_phone text,subtotal numeric,discount numeric,tax numeric,created_by uuid,created_at timestamptz default now());
    create table public.sale_items(id uuid primary key default gen_random_uuid(),sale_id uuid,product_id uuid,quantity numeric,cost_price numeric,service_name text,unit_price numeric,
      warranty_enabled boolean,warranty_months numeric,warranty_start date,warranty_end date,is_gift boolean,imei_omitted boolean);
    create table public.invoices(store_id uuid,sale_id uuid,invoice_no text);
    create table public.returns(id uuid default gen_random_uuid(),store_id uuid,sale_id uuid,product_id uuid,quantity numeric,refund_amount numeric,
      return_no text,refund_method text,created_at timestamptz default now());
    create table public.exchanges(id uuid default gen_random_uuid(),store_id uuid,sale_id uuid,exchange_no text,customer_id uuid,
      returned_value numeric,replacement_value numeric,difference_amount numeric,settlement_method text,reason text,idempotency_key text,created_by uuid,created_at timestamptz default now());
    create table public.exchange_items(exchange_id uuid,kind text,product_id uuid,quantity numeric,unit_price numeric,purchase_price numeric);
    create table public.purchases(id uuid,store_id uuid,supplier text,supplier_id uuid,invoice_ref text,notes text,payment_status text,
      total numeric,created_by uuid,idempotency_key text);
    create table public.purchase_items(purchase_id uuid,product_id uuid,quantity numeric,purchase_price numeric);
    create table public.warranty_claims(sale_id uuid);
    create table public.return_approval_requests(sale_id uuid,status text);
    create table ds_accounting.pos_events(id bigint generated always as identity,store_id uuid,source_kind text,source_id uuid,
      invoice_no text,event_kind text,effective_date date,reverses_id bigint,recorded_by uuid,lines jsonb);
    create function ds_accounting.payment_account(method text) returns text language sql as $$select case when method='Cash' then 'Cash' end$$;
    create function ds_accounting.balanced(lines jsonb) returns boolean language sql as $$
      select sum((line->>'debit')::numeric)=sum((line->>'credit')::numeric) from jsonb_array_elements(lines) line
    $$;
    create table public.audit_logs(store_id uuid,user_id uuid,action text,details jsonb);
    create table ds_recovery.sale_imei_reservations(store_id uuid,sale_id uuid,product_id uuid,imei text,released_at timestamptz);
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
  const loadOriginalFunction = async (file,name,patch = source=>source) => {
    const source = await readFile(new URL("../supabase/migrations/"+file,import.meta.url),"utf8");
    const start = source.indexOf("create or replace function public."+name+"(");
    const end = source.indexOf("$function$;",start);
    assert(start>=0&&end>start);
    await db.exec(patch(source.slice(start,end+"$function$;".length)));
  };
  await loadOriginalFunction("20260830072152_warranty_tracking_normalized_v19.sql","atomic_complete_sale",
    source=>source.replace("v_take * coalesce(v_batch.purchase_price,0)","v_take * v_batch.purchase_price")
      .replace("  v_subtotal numeric := 0;", "  v_subtotal numeric := 0; v_floor_total numeric:=0; v_floor numeric:=0;")
      .replace("    v_subtotal := v_subtotal", "    v_floor_total:=v_floor_total+v_floor*v_qty;\n    v_subtotal := v_subtotal")
      .replace("warranty_start, warranty_end)","warranty_start, warranty_end, is_gift, imei_omitted)")
      .replace("nullif(v_item->>'warranty_end','')::date","nullif(v_item->>'warranty_end','')::date,false,v_item->'imei_omitted' = 'true'::jsonb"));
  await loadOriginalFunction("20260830071314_purchase_ui_atomic_normalized_v17.sql","atomic_complete_purchase");
  await loadOriginalFunction("20260830080846_returns_exchanges_warranty_normalization_v19_full.sql","record_exchange");
  await migration("20261126053712_return_exchange_financial_integrity.sql");
  await migration("20261125065716_atomic_invoice_correction_and_cancellation.sql");
  await migration("20261222045501_counter_returns_and_damaged_stock.sql");
  await migration("20261223025535_correct_counter_fifo.sql");
  await migration("20261223080543_correct_on_hand_stock_cost.sql");
  await migration("20270101094642_offline_invoice_refund_date.sql");

  await sql("insert into public.profiles values($1,$3,'owner'),($2,$3,'staff')",[owner,staff,store]);
  await sql("insert into public.products(id,store_id,client_id,model,sku,stock_qty,pending_cost,review_status) values ($1,$3,'glass','QA Glass','G1',5,false,'live'),($2,$3,'phone','QA Phone','P1',2,false,'live')",[product,phone,store]);
  await sql("insert into public.stock_batches(store_id,product_id,qty,remaining_qty,purchase_price,created_at) values ($1,$2,2,2,15.50,now()-interval '1 day'),($1,$2,3,3,20,now()),($1,$3,1,1,800,now()-interval '1 day'),($1,$3,1,1,1000,now())",[store,product,phone]);
  const imei="490154203237518",other="490154203237526";
  const imeis=[{imei1:imei,status:"In Stock",productId:"phone",costPrice:1000},{imei1:other,status:"In Stock",productId:"phone",costPrice:800}];
  const initial={products:[{id:"glass",stock:5},{id:"phone",stock:2,units:imeis}],imeiRegistry:imeis,stockBatches:[],stockAdjustments:[],sales:[{invoiceNo:"QA-1",status:"Paid"}]};
  await sql("insert into public.store_state(store_id,state,version) values($1,$2,1)",[store,JSON.stringify(initial)]);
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
  const setUpPhone = async (stock, units, receipts) => {
    const state = await scalar("select state result from public.store_state");
    const next = {...state, products:state.products.map(p=>p.id==="phone"?{...p,stock,units}:p),
      sales:receipts, imeiRegistry:units, stockBatches:state.stockBatches.filter(b=>b.productId!=="phone")};
    await sql("update public.products set stock_qty=$1 where id=$2",[stock,phone]);
    return {next,version:await scalar("update public.store_state set state=$1,version=version+1 returning version result",[JSON.stringify(next)])};
  };
  const positivePhoneLots = () => scalar("select jsonb_agg(jsonb_build_array(remaining_qty,purchase_price) order by purchase_price) result from public.stock_batches where product_id=$1 and remaining_qty>0",[phone]);
  const splitLots = [{qty:1,purchasePrice:800},{qty:1,purchasePrice:1000}];
  const units = [{imei1:other,status:"In Stock",productId:"phone",costPrice:800},
    {imei1:imei,status:"In Stock",productId:"phone",costPrice:1000}];
  const soldUnits = units.map(u=>({...u,status:"Sold"}));
  const legacyInvoice = {invoiceNo:"QA-LEGACY",status:"Paid",items:[{productId:"phone",qty:2,batchConsumption:splitLots}]};
  const legacySaleId = "00000000-0000-4000-8000-000000000009";
  await sql("update public.stock_batches set remaining_qty=0 where product_id=$1",[phone]);
  await sql("insert into public.sales(id,store_id,invoice_no,status,total,amount_paid,due_amount,payment_method) values($1,$2,$3,'Paid',2600,2600,0,'Cash')",[legacySaleId,store,legacyInvoice.invoiceNo]);
  await sql("insert into public.sale_items(sale_id,product_id,quantity,cost_price) values($1,$2,2,900)",[legacySaleId,phone]);

  const cancelSplit = (invoice,before) => {
    const cancelled={...invoice,status:"Cancelled",cancelRefund:{date,amount:2600,method:"Cash"}};
    const candidate = {...before.next, sales:[cancelled],
      products:before.next.products.map(p=>p.id==="phone"?{...p,stock:2,units}:p),imeiRegistry:units};
    return scalar("select public.commit_invoice_correction_result($1,$2,null,'cancel','Customer returned both phones',$3,$4,null,null,null) result",
      [store,invoice.invoiceNo,JSON.stringify(candidate),before.version]);
  };
  const legacyBefore = await setUpPhone(0,soldUnits,[legacyInvoice]);
  await actor(staff);
  await assert.rejects(()=>cancelSplit(legacyInvoice,legacyBefore),/not authorized/);
  await actor(owner);
  const legacyResult = await cancelSplit(legacyInvoice,legacyBefore);
  assert.deepEqual(legacyResult.state.stockBatches.filter(b=>b.productId==="phone").map(b=>b.purchasePrice),[800,1000]);
  await assertStock(phone,2);
  assert.deepEqual(await positivePhoneLots(),[[1,800],[1,1000]]);

  // Checkout saves exact layers server-side even when the Staff snapshot
  // contains no private purchase cost or batchConsumption.
  const newInvoice = {invoiceNo:"QA-STAFF",status:"Paid",items:[{productId:"phone",qty:2}]};
  const nextSaleId = await scalar("select public.atomic_complete_sale($1,$2,'CI','', 'Cash',0,0,'qa-fifo-capture',$3) result",
    [store,newInvoice.invoiceNo,JSON.stringify([{product_id:phone,quantity:2,unit_price:1300}])]);
  assert.deepEqual(await scalar("select jsonb_agg((l->>'purchasePrice')::numeric order by n) result from ds_recovery.sale_item_fifo f join public.sale_items i on i.id=f.sale_item_id cross join lateral jsonb_array_elements(f.layers) with ordinality j(l,n) where i.sale_id=$1",[nextSaleId]),[800,1000]);
  await sql("update public.sales set amount_paid=2600,due_amount=0 where id=$1",[nextSaleId]);
  const staffBefore = await setUpPhone(0,soldUnits,[newInvoice]);
  await actor(owner);
  const staffResult = await cancelSplit(newInvoice,staffBefore);
  assert.deepEqual(staffResult.state.stockBatches.filter(b=>b.productId==="phone").map(b=>b.purchasePrice),[800,1000]);
  await assertStock(phone,2);
  assert.deepEqual(await positivePhoneLots(),[[1,800],[1,1000]]);

  // Mix one tracked phone with one untracked phone. The older ₹800 lot
  // remains reserved for the available IMEI even when it is first in FIFO.
  await setUpPhone(2,[units[0]],staffResult.state.sales);
  await actor(owner);
  const untracked = await write("phone","00000000-0000-4000-8000-000000000010",1,2);
  assert.equal(untracked.entry.costAmount,1000);
  await assertStock(phone,1);
  assert.deepEqual(await positivePhoneLots(),[[1,800]]);
  await actor(owner);
  const tracked = await write("phone","00000000-0000-4000-8000-000000000011",1,1,other);
  assert.equal(tracked.entry.costAmount,800);
  await assertStock(phone,0);
  console.log("PASS cancellation and refunds, original FIFO for legacy and staff sales, mixed IMEI damage, privacy, and repeat safety.");
  const mixer = "00000000-0000-4000-8000-000000000012";
  await sql("insert into public.products(id,store_id,client_id,model,sku,stock_qty,cost_price,selling_price,pending_cost,review_status) values($1,$2,'mixer','QA Mixer','M1',2,1850,2100,false,'live')",[mixer,store]);
  await sql("insert into public.stock_batches(store_id,product_id,qty,remaining_qty,purchase_price,source,created_at) values($1,$2,1,1,1850,'opening_catalog',now()-interval '1 day'),($1,$2,1,1,1950,'purchase',now())",[store,mixer]);
  const sellMixer = invoice => scalar("select public.atomic_complete_sale($1,$2,'CI','', 'Cash',0,0,$2,$3) result",
    [store,invoice,JSON.stringify([{product_id:mixer,quantity:1,unit_price:2100}])]);
  const originalSale = await sellMixer("QA-MIXER-OLD");
  await sql("update public.sales set amount_paid=2100,due_amount=0 where id=$1",[originalSale]);
  const mixerBase = await scalar("select state result from public.store_state");
  const yesterday=await scalar("select (((now() at time zone 'Asia/Kolkata')::date)-1)::text result");
  const dayBefore=await scalar("select (((now() at time zone 'Asia/Kolkata')::date)-2)::text result");
  const tomorrow=await scalar("select (((now() at time zone 'Asia/Kolkata')::date)+1)::text result");
  const originalReceipt = {invoiceNo:"QA-MIXER-OLD",date:yesterday,status:"Paid",total:2100,items:[{productId:"mixer",qty:1,cost:1850}]};
  const originalSnapshot = {...mixerBase,products:[...mixerBase.products,{id:"mixer",stock:1,purchasePrice:1850}],sales:[...mixerBase.sales,originalReceipt]};
  const originalVersion = await scalar("update public.store_state set state=$1,version=version+1 where store_id=$2 returning version result",[JSON.stringify(originalSnapshot),store]);
  const cancelledReceipt = {...originalReceipt,status:"Cancelled",cancelOperationId:"overnight-cancel-op",cancelRefund:{date:yesterday,amount:2100,method:"Cash"}};
  const next = {...originalSnapshot,sales:originalSnapshot.sales.map(s=>s.invoiceNo===originalReceipt.invoiceNo?cancelledReceipt:s)};
  await actor(owner);
  const postCancellation = candidate => scalar("select public.commit_invoice_correction_result($1,'QA-MIXER-OLD',null,'cancel','Customer returned mixer',$2,$3,null,null,null) result",[store,JSON.stringify(candidate),originalVersion]);
  for(const refundDate of [tomorrow,dayBefore,"not-a-date"]){
    const invalid={...next,sales:next.sales.map(s=>s.invoiceNo===originalReceipt.invoiceNo?{...s,cancelRefund:{...s.cancelRefund,date:refundDate}}:s)};
    await assert.rejects(()=>postCancellation(invalid),/refund does not match/);
  }
  const returned = await postCancellation(next);
  assert.equal(returned.state.sales.find(s=>s.invoiceNo==="QA-MIXER-OLD").cancelRefund.date,yesterday);
  assert.equal(returned.state.sales.find(s=>s.invoiceNo==="QA-MIXER-OLD").cancelOperationId,"overnight-cancel-op");
  console.log("PASS overnight offline cancellation preserves the original refund date and rejects future/pre-sale/invalid dates.");
  await assertStock(mixer,2);

  const correct = (version,expectedQty=1) => scalar(
    "select public.correct_on_hand_stock_cost($1,'mixer',$2,2,$3,1850,1850,1650,2100,null) result",
    [store,version,expectedQty]);
  await actor(staff);
  await assert.rejects(()=>correct(returned.version),/Owner access required/);
  await actor(owner);
  await assert.rejects(()=>correct(returned.version-1),/VERSION_CONFLICT/);
  await assert.rejects(()=>correct(returned.version,2),/STOCK_CHANGED/);
  const corrected = await correct(returned.version);
  assert.equal(corrected.state.products.find(p=>p.id==="mixer").purchasePrice,1650);
  assert.deepEqual(corrected.state.stockBatches.filter(b=>b.productId==="mixer").map(b=>b.purchasePrice).sort(),[1650,1950]);
  assert.equal(corrected.state.sales.find(s=>s.invoiceNo==="QA-MIXER-OLD").items[0].cost,1850);
  await assertStock(mixer,2);
  const oldCost = await scalar("select cost_price result from public.sale_items where sale_id=$1",[originalSale]);
  assert.equal(Number(oldCost),1850);
  assert.equal(await scalar("select jsonb_array_length(details->'lots') result from public.audit_logs where action='stock_cost_correction'"),1);
  // The unrelated older FIFO layer remains at its actual price. Selling it
  // first and then the corrected unit must use each layer's recorded cost.
  const earlier = await sellMixer("QA-MIXER-OTHER");
  const freshSale = await sellMixer("QA-MIXER-NEW");
  assert.equal(Number(await scalar("select cost_price result from public.sale_items where sale_id=$1",[earlier])),1950);
  assert.equal(Number(await scalar("select 2100-cost_price result from public.sale_items where sale_id=$1",[freshSale])),450);
  await assertStock(mixer,0);
  assert.equal(await scalar("select status result from public.sales where id=$1",[originalSale]),"Cancelled");
  console.log("PASS corrected returned stock at ₹1,650 yields ₹450 on a new ₹2,100 sale and preserves cancelled history and other cost lots.");

  // Exercise the restored production migration's ledger and refund stages.
  // The scoped fixture does not install the separate catalogue and OCR RPCs.
  const meterMigration=await readFile(new URL("../supabase/migrations/20261223094100_meter_based_wire_billing.sql",import.meta.url),"utf8");
  const columns=meterMigration.slice(0,meterMigration.indexOf("-- Keep the older"));
  await db.exec(columns);
  const paidSaleMigration=await readFile(new URL("../supabase/migrations/20261125060901_hardening_atomic_sale_payment_details.sql",import.meta.url),"utf8");
  await db.exec(paidSaleMigration.slice(paidSaleMigration.indexOf("CREATE OR REPLACE FUNCTION public.atomic_complete_sale_v2(")));
  const ledger=meterMigration.slice(meterMigration.indexOf("do $wire_ledger$"),meterMigration.indexOf("-- These callers"));
  await db.exec(ledger.slice(0,ledger.indexOf("  select pg_get_functiondef('public.set_product_review_status"))+"end $wire_ledger$;");
  await loadOriginalFunction("20260830080846_returns_exchanges_warranty_normalization_v19_full.sql","record_return",
    source=>source.replace("coalesce((v_item->>'refund_amount')::numeric, 0)","coalesce((v_item->>'refund_amount')::numeric,0)"));
  await db.exec(meterMigration.slice(meterMigration.indexOf("create function ds_recovery.meter_refund_amount"),meterMigration.indexOf("do $wire_receipts$")));
  const wire = "00000000-0000-4000-8000-000000000013";
  await sql("insert into public.products(id,store_id,client_id,model,category,stock_qty,stock_unit) values($1,$2,'qa-wire','QA Wire','Wire (per metre)',0,'meter')",[wire,store]);
  const purchaseWire = (quantity, key) => scalar("select public.atomic_complete_purchase($1,'CI Supplier',null,$2,'','Paid Cash',$2,$3) result",
    [store,key,JSON.stringify([{product_id:wire,quantity,purchase_price:10.01}])]);
  await assert.rejects(()=>purchaseWire(2.501,"wire-precision"),/invalid quantity/);
  const wirePurchase = await purchaseWire(4.5,"wire-inward");
  assert.equal(await purchaseWire(4.5,"wire-inward"),wirePurchase);
  assert.equal(Number(await scalar("select total result from public.purchases where id=$1",[wirePurchase])),45.05);
  await assertStock(wire,4.5);
  const salePayload = (product_id,quantity) => JSON.stringify([{product_id,quantity,unit_price:20.01,stock_unit:"meter"}]);
  const sellQuantity = (id,quantity,paid,key) => scalar("select public.atomic_complete_sale_v2($1,$2,'CI','','Cash',0,0,$2,$3,$4,0,null,null) result",
    [store,key,salePayload(id,quantity),paid]);
  await assert.rejects(()=>sellQuantity(product,0.5,10.01,"invalid-piece"),/invalid quantity/);
  await assert.rejects(()=>sellQuantity(wire,2.501,50.05,"invalid-wire"),/invalid quantity/);
  const wireSale = await sellQuantity(wire,2.5,50.03,"wire-sale");
  assert.equal(await sellQuantity(wire,2.5,50.03,"wire-sale"),wireSale);
  assert.equal(Number(await scalar("select total result from public.sales where id=$1",[wireSale])),50.03);
  assert.equal(await scalar("select stock_unit result from public.sale_items where sale_id=$1",[wireSale]),"meter");
  await assertStock(wire,2);
  const exchangeLine = quantity=>({product_id:wire,quantity,unit_price:20.01,purchase_price:10.01});
  const exchanged = await scalar("select public.record_exchange($1,$2,'wire-exchange',null,$3,$4,10.01,20.02,10.01,'Cash','CI exchange','wire-exchange') result",
    [store,wireSale,JSON.stringify([exchangeLine(0.5)]),JSON.stringify([exchangeLine(0.5),exchangeLine(0.5)])]);
  assert.ok(exchanged);
  await assertStock(wire,1.5);
  assert.equal(Number(await scalar("select sum(remaining_qty) result from public.stock_batches where product_id=$1",[wire])),1.5);
  assert.equal(Number(await scalar("select ds_recovery.meter_refund_amount($1,$2,$3,0.5) result",[store,wireSale,wire])),10);
  console.log("PASS fractional wire inward, FIFO sale, exchange, paise rounding and repeat safety.");
  const journalMigration=await readFile(new URL("../supabase/migrations/20261127085748_return_exchange_journal_postings.sql",import.meta.url),"utf8");
  await db.exec(journalMigration.slice(journalMigration.indexOf("CREATE OR REPLACE FUNCTION ds_accounting.reconcile_trade_adjustment(")));
  await migration("20261225093414_reconcile_metered_refund_paise.sql");
  await sql("insert into ds_accounting.pos_events(store_id,source_kind,source_id,event_kind) values($1,'pos',$2,'posting')",[store,wireSale]);
  const posted = (kind,reference) => scalar("select ds_accounting.reconcile_trade_adjustment($1,$2,$3,$4) result",[store,kind,reference,owner]);
  assert.equal((await posted("exchange",exchanged)).status,"posted");
  const refundId=await scalar("insert into public.returns(store_id,sale_id,product_id,quantity,refund_amount,refund_method) values ($1,$2,$3,0.5,10,'Cash') returning id result",[store,wireSale,wire]);
  assert.equal((await posted("return",refundId)).status,"posted");
  assert.equal((await posted("return",refundId)).status,"unchanged");
  await sql("update public.returns set refund_amount=9.99 where id=$1",[refundId]);
  assert.equal((await posted("return",refundId)).status,"review");
  console.log("PASS posted journal accepts cumulative metered refunds and rounds exchange lines before summing.");
}catch(error){
  console.error(error.message, error.detail||"",error.where||"",error.position||"");
  process.exitCode=1;
}finally{
  await db.close();
}
