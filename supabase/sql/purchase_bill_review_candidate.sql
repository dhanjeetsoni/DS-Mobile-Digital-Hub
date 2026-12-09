-- Private, owner-level purchase review. Drafts never touch live inventory.
create schema if not exists ds_purchase_review;
revoke all on schema ds_purchase_review from public,anon,authenticated;
grant usage on schema ds_purchase_review to authenticated;
create table ds_purchase_review.drafts (
 id uuid primary key default gen_random_uuid(),
 store_id uuid not null references public.stores(id) on delete cascade,
 created_by uuid not null references public.profiles(id),
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 payload jsonb not null,
 revision integer not null default 1,
 status text not null default 'needs_verification' check(status in ('needs_verification','posted')),
 purchase_id uuid references public.purchases(id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(store_id,source_hash)
);
create index purchase_review_creator_idx on ds_purchase_review.drafts(created_by);
create index purchase_review_purchase_idx on ds_purchase_review.drafts(purchase_id);
create index purchase_review_store_updated_idx on ds_purchase_review.drafts(store_id,updated_at desc);
alter table ds_purchase_review.drafts enable row level security;
revoke all on ds_purchase_review.drafts from public,anon,authenticated;

create function ds_purchase_review.owner_store() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare sid uuid;
begin
 select p.store_id into sid from public.profiles p where p.id=auth.uid() and p.role in ('owner','manager');
 if sid is null or not public.current_account_allowed() then raise exception 'Owner-level access required' using errcode='42501'; end if;
 return sid;
end $$;

create function ds_purchase_review.read_draft(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); d ds_purchase_review.drafts%rowtype;
begin
 select * into d from ds_purchase_review.drafts where id=p_id and store_id=sid;
 if not found then raise exception 'Draft not found'; end if;
 return jsonb_build_object('id',d.id,'hash',d.source_hash,'revision',d.revision,'status',d.status,'payload',d.payload,'purchaseId',d.purchase_id);
end $$;

create function ds_purchase_review.list_drafts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); result jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status,'supplier',d.payload->>'supplier','invoiceRef',d.payload->>'invoiceRef','invoiceDate',d.payload->>'invoiceDate','total',d.payload->'billTotal','lineCount',jsonb_array_length(d.payload->'lines'),'updatedAt',d.updated_at,'purchaseId',d.purchase_id) order by d.updated_at desc),'[]'::jsonb) into result
 from (select * from ds_purchase_review.drafts where store_id=sid order by (status='needs_verification') desc,updated_at desc limit 100) d;
 return result;
end $$;

create function ds_purchase_review.save_draft(p_id uuid,p_expected_revision integer,p_hash text,p_payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); did uuid;
begin
 if p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>2000000
 or jsonb_typeof(p_payload->'lines') is distinct from 'array' or jsonb_array_length(p_payload->'lines')>100
 or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid or oversized bill draft'; end if;
 if p_id is null then
  insert into ds_purchase_review.drafts(store_id,created_by,source_hash,payload) values(sid,auth.uid(),p_hash,p_payload)
  on conflict(store_id,source_hash) do nothing returning id into did;
  if did is null then select id into did from ds_purchase_review.drafts where store_id=sid and source_hash=p_hash; end if;
 else
  update ds_purchase_review.drafts set payload=p_payload,revision=revision+1,updated_at=now()
  where id=p_id and store_id=sid and source_hash=p_hash and status='needs_verification' and revision=p_expected_revision returning id into did;
  if did is null then raise exception 'Draft changed on another device or already posted. Reopen it before editing.'; end if;
 end if;
 return ds_purchase_review.read_draft(did);
end $$;

create function ds_purchase_review.discard_draft(p_id uuid,p_revision integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store();
begin
 delete from ds_purchase_review.drafts where id=p_id and store_id=sid and status='needs_verification' and revision=p_revision;
 if not found then raise exception 'Draft changed or already posted'; end if;
 return true;
end $$;

create function ds_purchase_review.post_draft(p_id uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 sid uuid:=ds_purchase_review.owner_store(); d ds_purchase_review.drafts%rowtype;
 st public.store_state%rowtype; v_state jsonb; v_products jsonb; v_purchases jsonb; v_batches jsonb; v_suppliers jsonb;
 l jsonb; v_payload jsonb; v_items jsonb:='[]'::jsonb; v_ids uuid[]:='{}'; v_product public.products%rowtype;
 v_id uuid; v_local text; v_name text; v_brand text; v_category text; v_photo text; v_sku text; v_qty numeric; v_cost numeric; v_sell numeric; v_floor numeric; v_mrp numeric;
 v_total numeric:=0; v_bill_total numeric; v_supplier text; v_ref text; v_source_date date; v_book_date date:=(now() at time zone 'Asia/Kolkata')::date; v_payment text; v_notes text;
 v_supplier_id uuid; v_supplier_local text; v_supplier_count integer; v_existing_supplier jsonb;
 v_purchase_id uuid; v_version bigint; v_row record; v_snapshot jsonb; v_batch record;
begin
 select * into d from ds_purchase_review.drafts where id=p_id and store_id=sid for update;
 if not found then raise exception 'Draft not found'; end if;
 if d.status='posted' then return jsonb_build_object('purchaseId',d.purchase_id,'alreadyPosted',true); end if;
 if p_revision is distinct from d.revision then raise exception 'Draft changed. Reopen and review.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('purchase-review:'||sid::text,0));
 select * into st from public.store_state where store_id=sid for update;
 if not found then raise exception 'Store state unavailable'; end if;
 v_state:=st.state; v_payload:=d.payload;
 v_products:=coalesce(v_state->'products','[]'::jsonb); v_purchases:=coalesce(v_state->'purchases','[]'::jsonb);
 v_batches:=coalesce(v_state->'stockBatches','[]'::jsonb); v_suppliers:=coalesce(v_state->'suppliers','[]'::jsonb);
 v_supplier:=trim(coalesce(v_payload->>'supplier','')); v_ref:=trim(coalesce(v_payload->>'invoiceRef','')); v_payment:=v_payload->>'payment';
 if v_supplier='' or length(v_supplier)>200 or v_ref='' or length(v_ref)>100 or coalesce(v_payload->>'invoiceDate','') !~ '^\d{4}-\d{2}-\d{2}$'
 or v_payment is null or v_payment not in ('Paid Cash','Paid Online','Purchased on Credit (Udhaar)')
 or v_payload->'reviewed' is distinct from 'true'::jsonb or jsonb_typeof(v_payload->'billTotal') is distinct from 'number'
 or jsonb_array_length(v_payload->'lines') not between 1 and 100 then raise exception 'Verify supplier, invoice number/date, payment, total and all lines'; end if;
 v_source_date:=(v_payload->>'invoiceDate')::date;
 if v_source_date>v_book_date then raise exception 'Invoice date cannot be in the future'; end if;
 v_bill_total:=(v_payload->>'billTotal')::numeric;
 if v_bill_total<0 or v_bill_total>1000000000 or v_bill_total<>round(v_bill_total,2) then raise exception 'Invalid verified invoice total'; end if;
 if exists(select 1 from public.purchases where store_id=sid and lower(trim(coalesce(supplier,'')))=lower(v_supplier) and lower(trim(coalesce(invoice_ref,'')))=lower(v_ref))
 or exists(select 1 from jsonb_array_elements(v_purchases) x where lower(trim(coalesce(x->>'supplier','')))=lower(v_supplier) and lower(trim(coalesce(x->>'invoiceRef','')))=lower(v_ref))
 then raise exception 'A purchase with this supplier and bill number already exists'; end if;
 v_notes:='Verified supplier bill import; original invoice date '||v_source_date::text||'; booked '||v_book_date::text||'; verified landed cost.';
 -- All writes below are in one transaction. A failed line or total rolls back everything.
 for l in select value from jsonb_array_elements(v_payload->'lines') loop
  if l->'verified' is distinct from 'true'::jsonb or l->'serialized' is distinct from 'false'::jsonb
  or jsonb_typeof(l->'quantity') is distinct from 'number' or jsonb_typeof(l->'landedCost') is distinct from 'number'
  then raise exception 'Every line needs verification; serial/IMEI items require dedicated registration'; end if;
  v_qty:=(l->>'quantity')::numeric; v_cost:=(l->>'landedCost')::numeric;
  if v_qty<1 or v_qty>100000 or trunc(v_qty)<>v_qty or v_cost<0 or v_cost>100000000 or v_cost<>round(v_cost,2) then raise exception 'Invalid quantity or verified landed cost'; end if;
  v_total:=v_total+v_qty*v_cost;
  v_name:=trim(coalesce(l->>'name','')); v_brand:=trim(coalesce(l->>'brand','')); v_category:=trim(coalesce(l->>'category','')); v_photo:=coalesce(l->>'photo','');
  if v_name='' or length(v_name)>200 or length(v_brand)>100 or v_category='' or length(v_category)>100
    or lower(v_category) in ('new mobile','second-hand mobile','mobile phone','mobile phones','smartphone','keypad phone','mobile','mobiles')
  then raise exception 'Invalid product or phone/IMEI item: use dedicated device registration'; end if;
  if length(v_photo)>100000 or (v_photo<>'' and (l->'photoVerified' is distinct from 'true'::jsonb or v_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$')) then raise exception 'Only verified, cropped product photos allowed'; end if;
  v_local:=nullif(trim(coalesce(l->>'existingId','')),'');
  if v_local is not null then
   select * into v_product from public.products p where p.store_id=sid and (p.id::text=v_local or p.client_id=v_local) and p.review_status='live' for update;
   if not found or v_product.is_mobile_phone or lower(coalesce(v_product.category,'')) in ('new mobile','second-hand mobile','mobile phone','mobile phones','smartphone','keypad phone','mobile','mobiles') then raise exception 'Existing product unavailable or requires IMEI registration'; end if;
   if v_product.selling_price<=0 or v_product.selling_price<v_cost then raise exception 'Existing selling price must cover verified landed cost; edit catalog first'; end if;
   v_id:=v_product.id;
  else
   if exists(select 1 from public.products p where p.store_id=sid and lower(trim(coalesce(p.model,'')))=lower(v_name) and (v_brand='' or lower(trim(coalesce(p.brand,'')))=lower(v_brand))) then raise exception 'Matching product exists; select it explicitly rather than duplicating stock'; end if;
   if jsonb_typeof(l->'sellingPrice') is distinct from 'number' then raise exception 'Selling price required'; end if;
   v_sell:=(l->>'sellingPrice')::numeric; v_floor:=nullif(l->>'confidentialPrice','')::numeric; v_mrp:=nullif(l->>'mrp','')::numeric;
   if v_sell<=0 or v_sell>100000000 or v_sell<v_cost or v_sell<>round(v_sell,2) or (v_floor is not null and (v_floor<v_cost or v_floor>v_sell or v_floor<>round(v_floor,2))) or (v_mrp is not null and (v_mrp<v_sell or v_mrp>100000000 or v_mrp<>round(v_mrp,2))) then raise exception 'Verify selling, confidential and MRP prices'; end if;
   v_id:=gen_random_uuid(); v_sku:='JAM-'||replace(v_id::text,'-','');
   insert into public.products(id,store_id,client_id,sku,model,brand,category,photo,photos,cost_price,selling_price,confidential_price,mrp,pending_cost,stock_qty,min_stock,supplier,review_status)
   values(v_id,sid,v_id::text,v_sku,v_name,v_brand,v_category,nullif(v_photo,''),case when v_photo='' then '[]'::jsonb else jsonb_build_array(v_photo) end,v_cost,v_sell,v_floor,v_mrp,false,0,0,v_supplier,'pending_review');
  end if;
  if v_id=any(v_ids) then raise exception 'Combine duplicate lines for the same product before approval'; end if;
  v_ids:=array_append(v_ids,v_id);
  v_items:=v_items||jsonb_build_array(jsonb_build_object('product_id',v_id,'quantity',v_qty,'purchase_price',v_cost));
 end loop;
 if v_total>1000000000 or round(v_total,2)<>v_bill_total then raise exception 'Verified line total does not match invoice total; allocate freight, discounts and tax before approval'; end if;
 if v_payment='Purchased on Credit (Udhaar)' then
  select count(*) into v_supplier_count from public.suppliers where store_id=sid and lower(trim(name))=lower(v_supplier);
  if v_supplier_count>1 then raise exception 'Duplicate supplier names need reconciliation'; end if;
  select id,coalesce(client_id,id::text) into v_supplier_id,v_supplier_local from public.suppliers where store_id=sid and lower(trim(name))=lower(v_supplier);
  select count(*) into v_supplier_count from jsonb_array_elements(v_suppliers) x where lower(trim(coalesce(x->>'name','')))=lower(v_supplier);
  if v_supplier_count>1 then raise exception 'Duplicate supplier names need reconciliation'; end if;
  select x into v_existing_supplier from jsonb_array_elements(v_suppliers) x where lower(trim(coalesce(x->>'name','')))=lower(v_supplier);
  if v_supplier_id is null then
   v_supplier_id:=gen_random_uuid(); v_supplier_local:=coalesce(v_existing_supplier->>'id',v_supplier_id::text);
   insert into public.suppliers(id,store_id,client_id,name,category,opening_payable,created_by) values(v_supplier_id,sid,v_supplier_local,v_supplier,'General',coalesce((v_existing_supplier->>'totalPayable')::numeric,0),auth.uid());
  end if;
  if v_existing_supplier is null then
   v_suppliers:=v_suppliers||jsonb_build_array(jsonb_build_object('id',v_supplier_local,'name',v_supplier,'phone','','category','General','totalPayable',v_total,'createdAt',now()));
  else
   v_supplier_local:=v_existing_supplier->>'id';
   select jsonb_agg(case when x->>'id'=v_supplier_local then x||jsonb_build_object('totalPayable',coalesce((x->>'totalPayable')::numeric,0)+v_total) else x end order by ord) into v_suppliers from jsonb_array_elements(v_suppliers) with ordinality a(x,ord);
  end if;
 end if;
 v_purchase_id:=public.atomic_complete_purchase(sid,v_supplier,v_supplier_id,v_ref,v_notes,v_payment,'bill-review:'||d.id::text,v_items);
 -- Set new and existing products live only after every line and the purchase succeeded.
 update public.products set review_status='live',pending_cost=false,updated_at=now() where store_id=sid and id=any(v_ids);
 for v_row in select pi.id as item_id,pi.quantity,pi.purchase_price,p.* from public.purchase_items pi join public.products p on p.id=pi.product_id where pi.purchase_id=v_purchase_id loop
  v_local:=coalesce(v_row.client_id,v_row.id::text);
  select x into v_snapshot from jsonb_array_elements(v_products) x where x->>'id' in (v_local,v_row.id::text) limit 1;
  if v_snapshot is null then
   v_snapshot:=jsonb_build_object('id',v_local,'name',coalesce(v_row.model,''),'brand',coalesce(v_row.brand,''),'category',coalesce(v_row.category,'General'),'sku',coalesce(v_row.sku,''),'barcode',coalesce(v_row.barcode,''),'photo',coalesce(v_row.photo,''),'photos',v_row.photos,'purchasePrice',v_row.cost_price,'pendingCost',false,'confidentialPrice',v_row.confidential_price,'sellingPrice',v_row.selling_price,'mrp',v_row.mrp,'stock',v_row.stock_qty,'minStock',v_row.min_stock,'warrantyEnabled',v_row.warranty_enabled,'warrantyMonths',v_row.warranty_months,'requireCustomerDetails',v_row.require_customer_details,'supplier',coalesce(v_row.supplier,''),'notes',coalesce(v_row.notes,''),'compatibleModels',v_row.compatible_models,'createdAt',v_row.created_at,'reviewStatus','live');
   v_products:=v_products||jsonb_build_array(v_snapshot);
  else
   v_local:=v_snapshot->>'id';
   select jsonb_agg(case when x->>'id'=v_local then x||jsonb_build_object('stock',v_row.stock_qty,'purchasePrice',v_row.cost_price,'pendingCost',false,'reviewStatus','live') else x end order by ord) into v_products from jsonb_array_elements(v_products) with ordinality a(x,ord);
  end if;
  v_purchases:=v_purchases||jsonb_build_array(jsonb_build_object('id',v_row.item_id,'productId',v_local,'productName',v_row.model,'qty',v_row.quantity,'purchasePrice',v_row.purchase_price,'total',v_row.quantity*v_row.purchase_price,'supplier',v_supplier,'supplierId',v_supplier_local,'date',v_book_date,'notes',v_notes,'invoiceRef',v_ref,'paymentStatus',v_payment));
  for v_batch in select * from public.stock_batches b where b.store_id=sid and b.product_id=v_row.id and b.source='purchase' and b.ref=v_ref and b.created_at=now() loop
   v_batches:=v_batches||jsonb_build_array(jsonb_build_object('id',v_batch.id,'productId',v_local,'qty',v_batch.qty,'remainingQty',v_batch.remaining_qty,'purchasePrice',v_batch.purchase_price,'date',v_book_date,'supplier',v_supplier,'source','purchase','ref',v_ref,'createdAt',v_batch.created_at));
  end loop;
 end loop;
 v_state:=v_state||jsonb_build_object('products',v_products,'purchases',v_purchases,'stockBatches',v_batches,'suppliers',v_suppliers);
 v_version:=public.save_store_state(v_state,st.version);
 update ds_purchase_review.drafts set status='posted',purchase_id=v_purchase_id,revision=revision+1,updated_at=now() where id=d.id;
 return jsonb_build_object('purchaseId',v_purchase_id,'version',v_version,'total',v_total,'alreadyPosted',false);
end $$;

-- Public wrappers run as the caller; privileged implementation stays in the private schema.
create function public.list_purchase_bill_reviews() returns jsonb language sql security invoker set search_path='' as $$select ds_purchase_review.list_drafts()$$;
create function public.get_purchase_bill_review(p_id uuid) returns jsonb language sql security invoker set search_path='' as $$select ds_purchase_review.read_draft(p_id)$$;
create function public.save_purchase_bill_review(p_id uuid,p_expected_revision integer,p_hash text,p_payload jsonb) returns jsonb language sql security invoker set search_path='' as $$select ds_purchase_review.save_draft(p_id,p_expected_revision,p_hash,p_payload)$$;
create function public.discard_purchase_bill_review(p_id uuid,p_revision integer) returns boolean language sql security invoker set search_path='' as $$select ds_purchase_review.discard_draft(p_id,p_revision)$$;
create function public.post_purchase_bill_review(p_id uuid,p_revision integer) returns jsonb language sql security invoker set search_path='' as $$select ds_purchase_review.post_draft(p_id,p_revision)$$;
revoke all on all functions in schema ds_purchase_review from public,anon,authenticated;
grant execute on function ds_purchase_review.list_drafts(),ds_purchase_review.read_draft(uuid),ds_purchase_review.save_draft(uuid,integer,text,jsonb),ds_purchase_review.discard_draft(uuid,integer),ds_purchase_review.post_draft(uuid,integer) to authenticated;
revoke all on function public.list_purchase_bill_reviews(),public.get_purchase_bill_review(uuid),public.save_purchase_bill_review(uuid,integer,text,jsonb),public.discard_purchase_bill_review(uuid,integer),public.post_purchase_bill_review(uuid,integer) from public,anon,authenticated;
grant execute on function public.list_purchase_bill_reviews(),public.get_purchase_bill_review(uuid),public.save_purchase_bill_review(uuid,integer,text,jsonb),public.discard_purchase_bill_review(uuid,integer),public.post_purchase_bill_review(uuid,integer) to authenticated;
