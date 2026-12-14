create schema if not exists ds_counter_inventory;
revoke all on schema ds_counter_inventory from public,anon,authenticated;
create table ds_counter_inventory.count_receipts(
 store_id uuid not null, operation uuid not null, counts jsonb not null, version bigint not null,
 primary key(store_id,operation)
);
create function public.post_owner_physical_count(p_store uuid,p_operation uuid,p_counts jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare
 st public.store_state%rowtype; prod public.products%rowtype; receipt ds_counter_inventory.count_receipts%rowtype;
 state jsonb; batches jsonb; products jsonb; adjustments jsonb; row jsonb; item jsonb; idx integer;
 expected integer; counted integer; delta integer; remaining numeric; taken numeric; lot record; movement uuid; version bigint;
 stamp timestamptz:=now(); day text:=(now() at time zone 'Asia/Kolkata')::date::text;
begin
 if auth.uid() is null or not public.current_account_allowed() or not exists(
  select 1 from public.profiles where id=auth.uid() and store_id=p_store and role='owner'
 ) then raise exception 'Owner login required'; end if;
 if p_operation is null or jsonb_typeof(p_counts) is distinct from 'array' or jsonb_array_length(p_counts) not between 1 and 1000 then
  raise exception 'Confirm between 1 and 1000 counted items'; end if;
 select * into strict st from public.store_state where store_id=p_store for update;
 select * into receipt from ds_counter_inventory.count_receipts where store_id=p_store and operation=p_operation;
 if found then
  if receipt.counts<>p_counts then raise exception 'Count already posted with different values'; end if;
  return receipt.version;
 end if;
 if (select count(distinct x->>'productId') from jsonb_array_elements(p_counts) x)<>jsonb_array_length(p_counts)
 then raise exception 'Missing or repeated counted item'; end if;
 -- Use the same product lock order as checkout.
 perform p.id from public.products p where p.store_id=p_store and exists(
  select 1 from jsonb_array_elements(p_counts) x where x->>'productId' in (p.client_id,p.id::text)
 ) order by p.id for update;
 state:=st.state;products:=state->'products';batches:=coalesce(state->'stockBatches','[]');adjustments:=coalesce(state->'stockAdjustments','[]');
 for row in select x from jsonb_array_elements(p_counts) x order by x->>'productId' loop
  if coalesce(row->>'counted','') !~ '^[0-9]{1,10}$' or coalesce(row->>'expected','') !~ '^[0-9]{1,10}$' then raise exception 'Enter whole quantities';end if;
  expected:=(row->>'expected')::integer;counted:=(row->>'counted')::integer;delta:=counted-expected;
  select x,n-1 into strict item,idx from jsonb_array_elements(products) with ordinality a(x,n) where x->>'id'=row->>'productId';
  select * into strict prod from public.products where store_id=p_store and (client_id=item->>'id' or id::text=item->>'id') for update;
  if prod.is_mobile_phone or coalesce((item->>'isMobilePhone')::boolean,false) or jsonb_array_length(coalesce(item->'units','[]'))>0
    then raise exception 'Use IMEI reconciliation for serialized stock'; end if;
  if prod.review_status='pending_review' or coalesce((item->>'pendingCost')::boolean,false) and delta>0 or delta>0 and (prod.pending_cost or prod.cost_price is null) then
    raise exception 'Verify the product and its cost before adding stock'; end if;
  if (item->>'stock')::numeric is distinct from expected or prod.stock_qty is distinct from expected
     or (select coalesce(sum((x->>'remainingQty')::numeric),0) from jsonb_array_elements(batches) x where x->>'productId'=item->>'id')<>expected
     or (select coalesce(sum(remaining_qty),0) from public.stock_batches where store_id=p_store and product_id=prod.id)<>expected then
    raise exception 'Stock changed or FIFO requires review for %. Recount before posting.',item->>'name';end if;
  if delta=0 then continue;end if;
  movement:=public.atomic_apply_stock_adjustment_checked(p_store,prod.id,expected,delta,'Physical stock count',p_operation::text||':'||prod.id::text);
  if delta>0 then
   batches:=batches||jsonb_build_array(jsonb_build_object('id',movement,'productId',item->>'id','qty',delta,'remainingQty',delta,'purchasePrice',prod.cost_price,'date',day,'supplier','','source','adjustment','ref',p_operation,'createdAt',stamp));
  else
   remaining:=-delta;
   for lot in select x,n-1 as i from jsonb_array_elements(batches) with ordinality a(x,n)
     where x->>'productId'=item->>'id' and (x->>'remainingQty')::numeric>0 order by x->>'date',x->>'createdAt',n loop
    exit when remaining=0;
    taken:=least(remaining,(lot.x->>'remainingQty')::numeric);
    batches:=jsonb_set(batches,array[lot.i::text,'remainingQty'],to_jsonb((lot.x->>'remainingQty')::numeric-taken));remaining:=remaining-taken;
   end loop;
  end if;
  products:=jsonb_set(products,array[idx::text,'stock'],to_jsonb(counted));
  adjustments:=adjustments||jsonb_build_array(jsonb_build_object('id',movement,'productId',item->>'id','productName',item->>'name','previousStock',expected,'newStock',counted,'delta',delta,'reason','Physical stock count','notes',p_operation,'date',day,'time',to_char(stamp at time zone 'Asia/Kolkata','HH24:MI'),'createdAt',stamp));
 end loop;
 version:=public.save_store_state(state||jsonb_build_object('products',products,'stockBatches',batches,'stockAdjustments',adjustments),st.version);
 insert into ds_counter_inventory.count_receipts values(p_store,p_operation,p_counts,version);
 return version;
end $$;
revoke all on function public.post_owner_physical_count(uuid,uuid,jsonb) from public,anon;
grant execute on function public.post_owner_physical_count(uuid,uuid,jsonb) to authenticated;

create function public.purchase_original_for_batch(p_store uuid,p_supplier text,p_ref text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.current_account_allowed() or not exists(select 1 from public.profiles where id=auth.uid() and store_id=p_store and role='owner') then raise exception 'Owner required';end if;
 select jsonb_build_object('id',d.id,'hash',d.source_hash) into result from ds_purchase_review.drafts d
 join public.purchases p on p.id=d.purchase_id and p.store_id=d.store_id
 where d.store_id=p_store and d.status='posted' and lower(trim(p.supplier))=lower(trim(p_supplier)) and lower(trim(p.invoice_ref))=lower(trim(p_ref));
 return result;
end $$;
revoke all on function public.purchase_original_for_batch(uuid,text,text) from public,anon;
grant execute on function public.purchase_original_for_batch(uuid,text,text) to authenticated;
