create table public.counter_supplier_returns(
 id uuid primary key,store_id uuid not null,product_id uuid not null,local_id text not null,batch_id text not null,
 supplier text not null,invoice_ref text not null,qty integer not null check(qty>0),unit_cost numeric(15,2) not null,
 dispatch_ref text not null,recorded_by uuid not null,created_at timestamptz not null default now()
);
create unique index supplier_return_dispatch_reference on public.counter_supplier_returns(store_id,batch_id,lower(dispatch_ref));
create index supplier_returns_product on public.counter_supplier_returns(store_id,local_id,created_at desc);
create table public.counter_supplier_resolutions(
 id uuid primary key,claim_id uuid not null references public.counter_supplier_returns(id),store_id uuid not null,
 kind text not null check(kind in ('Replacement','Credit note','Refund')),qty integer not null check(qty>0),
 amount numeric(15,2) not null,reference text not null,recorded_by uuid not null,created_at timestamptz not null default now(),
 unique(claim_id,kind,reference)
);
alter table public.counter_supplier_returns enable row level security;
alter table public.counter_supplier_resolutions enable row level security;
create policy read_supplier_returns on public.counter_supplier_returns for select to authenticated using(public.counter_register_owner(store_id));
create policy read_supplier_resolutions on public.counter_supplier_resolutions for select to authenticated using(public.counter_register_owner(store_id));
revoke all on public.counter_supplier_returns,public.counter_supplier_resolutions from public,anon,authenticated;
grant select on public.counter_supplier_returns,public.counter_supplier_resolutions to authenticated;

create function public.dispatch_supplier_return(p_store uuid,p_batch text,p_qty integer,p_reference text,p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare st public.store_state%rowtype; prod public.products%rowtype; lot public.stock_batches%rowtype;
 old public.counter_supplier_returns%rowtype;batch jsonb; product jsonb;bi int;pi int;sid text;
begin
 if not ds_counter_inventory.is_owner(p_store) then raise exception 'Owner required';end if;
 if p_qty is null or p_qty<=0 or p_id is null or coalesce(length(trim(p_reference)),0) not between 1 and 100 then raise exception 'Check dispatch quantity and reference';end if;
 select * into strict st from public.store_state where store_id=p_store for update;
 select * into old from public.counter_supplier_returns where id=p_id;
 if found then
  if (old.store_id,old.batch_id,old.qty,old.dispatch_ref) is distinct from (p_store,p_batch,p_qty,trim(p_reference)) then raise exception 'Dispatch reference conflict';end if;
  return old.id;
 end if;
 select x,n-1 into strict batch,bi from jsonb_array_elements(st.state->'stockBatches') with ordinality a(x,n) where x->>'id'=p_batch and x->>'source'='purchase';
 sid:=batch->>'productId';
 select x,n-1 into strict product,pi from jsonb_array_elements(st.state->'products') with ordinality a(x,n) where x->>'id'=sid;
 select * into strict prod from public.products where store_id=p_store and (id::text=sid or client_id=sid) for update;
 if prod.review_status='pending_review' then raise exception 'Verify the product before dispatch';end if;
 if prod.is_mobile_phone or jsonb_array_length(coalesce(product->'units','[]'))>0 then raise exception 'Serialized units require serial-specific return';end if;
 -- Legacy device batch IDs differ from relational IDs. Require an unambiguous real supplier invoice and matching purchase lot.
 select b.* into strict lot from public.stock_batches b where b.store_id=p_store and b.product_id=prod.id and b.source='purchase'
 and b.ref=batch->>'ref' and b.purchase_price=(batch->>'purchasePrice')::numeric
 and exists(select 1 from public.purchases p join public.purchase_items i on i.purchase_id=p.id and i.product_id=b.product_id
   where p.store_id=p_store and p.invoice_ref=b.ref and lower(trim(p.supplier))=lower(trim(batch->>'supplier'))
     and p.created_at=b.created_at and i.purchase_price=b.purchase_price)
 and (b.id::text=p_batch or not exists(select 1 from public.stock_batches exact where exact.store_id=p_store and exact.id::text=p_batch)) for update;
 if lot.remaining_qty is distinct from (batch->>'remainingQty')::numeric or lot.remaining_qty<p_qty or
    prod.stock_qty is distinct from (product->>'stock')::numeric or prod.stock_qty<p_qty then raise exception 'Refresh stock and verify this purchase lot';end if;
 update public.stock_batches set remaining_qty=remaining_qty-p_qty where id=lot.id;
 update public.products set stock_qty=stock_qty-p_qty where id=prod.id;
 insert into public.stock_movements(store_id,product_id,movement_type,quantity,reference,created_by,idempotency_key)
 values(p_store,prod.id,'adjustment',-p_qty,'Supplier return '||trim(p_reference),auth.uid(),'supplier-send:'||p_id);
 st.state:=jsonb_set(st.state,array['products',pi::text,'stock'],to_jsonb(prod.stock_qty-p_qty));
 st.state:=jsonb_set(st.state,array['stockBatches',bi::text,'remainingQty'],to_jsonb(lot.remaining_qty-p_qty));
 perform public.save_store_state(st.state,st.version);
 insert into public.counter_supplier_returns values(p_id,p_store,prod.id,sid,p_batch,batch->>'supplier',batch->>'ref',p_qty,lot.purchase_price,trim(p_reference),auth.uid(),now());
 return p_id;
end $$;

create function public.resolve_supplier_return(p_store uuid,p_claim uuid,p_kind text,p_qty integer,p_amount numeric,p_ref text,p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare st public.store_state%rowtype;c public.counter_supplier_returns%rowtype;prev public.counter_supplier_resolutions%rowtype;
 product jsonb;pi integer;prod public.products%rowtype;lot uuid:=gen_random_uuid();batch jsonb;resolved integer;
begin
 if not ds_counter_inventory.is_owner(p_store) then raise exception 'Owner required';end if;
 if p_qty is null or p_qty<=0 or p_kind is null or p_kind not in ('Replacement','Credit note','Refund') or p_id is null or
 coalesce(length(trim(p_ref)),0) not between 1 and 100 or p_amount is null or p_amount<0 or p_amount>=1e12 or p_amount<>round(p_amount,2)
 or (p_kind='Replacement')<>(p_amount=0) then raise exception 'Check resolution, pieces, amount and receipt reference';end if;
 select * into strict st from public.store_state where store_id=p_store for update;
 select * into strict c from public.counter_supplier_returns where id=p_claim and store_id=p_store for update;
 select * into prev from public.counter_supplier_resolutions where id=p_id;
 if found then
  if (prev.claim_id,prev.kind,prev.qty,prev.amount,prev.reference) is distinct from (p_claim,p_kind,p_qty,p_amount,trim(p_ref)) then raise exception 'Resolution reference conflict';end if;
  return prev.id;
 end if;
 select coalesce(sum(qty),0) into resolved from public.counter_supplier_resolutions where claim_id=p_claim;
 if resolved+p_qty>c.qty then raise exception 'Quantity exceeds unresolved pieces';end if;
 if p_kind='Replacement' then
  select x,n-1 into strict product,pi from jsonb_array_elements(st.state->'products') with ordinality a(x,n) where x->>'id'=c.local_id;
  select * into strict prod from public.products where id=c.product_id and store_id=p_store for update;
  if prod.stock_qty is distinct from (product->>'stock')::numeric then raise exception 'Refresh stock before receiving replacement';end if;
  insert into public.stock_batches(id,store_id,product_id,qty,remaining_qty,purchase_price,source,ref)
  values(lot,p_store,prod.id,p_qty,p_qty,c.unit_cost,'adjustment',trim(p_ref));
  insert into public.stock_movements(store_id,product_id,movement_type,quantity,reference,created_by,idempotency_key)
  values(p_store,prod.id,'adjustment',p_qty,'Supplier replacement '||trim(p_ref),auth.uid(),'supplier-replace:'||p_id);
  update public.products set stock_qty=stock_qty+p_qty where id=prod.id;
  batch:=jsonb_build_object('id',lot,'productId',c.local_id,'qty',p_qty,'remainingQty',p_qty,'purchasePrice',c.unit_cost,
   'date',(now() at time zone 'Asia/Kolkata')::date,'supplier',c.supplier,'source','supplier-replacement','ref',trim(p_ref),'createdAt',now());
  st.state:=jsonb_set(st.state,array['products',pi::text,'stock'],to_jsonb(prod.stock_qty+p_qty));
  perform public.save_store_state(jsonb_set(st.state,'{stockBatches}',(st.state->'stockBatches')||jsonb_build_array(batch)),st.version);
 elsif p_kind='Credit note' then
  select x into strict product from jsonb_array_elements(st.state->'suppliers') x where lower(trim(x->>'name'))=lower(trim(c.supplier));
  insert into public.counter_supplier_funds(store_id,party_id,kind,reference,amount,date)
  values(p_store,product->>'id','Credit note',trim(p_ref),p_amount,(now() at time zone 'Asia/Kolkata')::date);
 end if;
 insert into public.counter_supplier_resolutions values(p_id,p_claim,p_store,p_kind,p_qty,p_amount,trim(p_ref),auth.uid(),now());
 return p_id;
end $$;
revoke all on function public.dispatch_supplier_return(uuid,text,integer,text,uuid),public.resolve_supplier_return(uuid,uuid,text,integer,numeric,text,uuid) from public,anon;
grant execute on function public.dispatch_supplier_return(uuid,text,integer,text,uuid),public.resolve_supplier_return(uuid,uuid,text,integer,numeric,text,uuid) to authenticated;
