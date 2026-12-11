-- Only new app tickets opt in. Historical tickets are never replayed.
set local lock_timeout='3s';
create table ds_recovery.repair_part_issues (
 store_id uuid not null references public.stores(id) on delete cascade,
 job_id text not null,
 client_product text not null,
 product_id uuid not null references public.products(id),
 imei text check (imei ~ '^[0-9]{15}$'),
 cost_amount numeric not null check (cost_amount>=0),
 movement_id uuid not null references public.stock_movements(id),
 primary key (store_id,job_id),
 unique(store_id,imei)
);
alter table ds_recovery.repair_part_issues enable row level security;
revoke all on ds_recovery.repair_part_issues from public,anon,authenticated;

create function ds_recovery.check_repair_unit_before_sale()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('repair-unit:'||new.store_id||':'||new.imei,0));
 if exists(select 1 from ds_recovery.repair_part_issues where store_id=new.store_id and imei=new.imei) then
  raise exception 'IMEI already installed in a repair';
 end if;
 return new;
end $$;
revoke all on function ds_recovery.check_repair_unit_before_sale() from public,anon,authenticated;
create trigger check_repair_unit_before_sale before insert on ds_recovery.sale_imei_reservations
for each row execute function ds_recovery.check_repair_unit_before_sale();

create function ds_recovery.sync_repair_part_issues() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 j jsonb; prev jsonb; old_jobs jsonb; new_jobs jsonb; part jsonb; old_product jsonb; idx text; job_key text; unit_id text;
 issue ds_recovery.repair_part_issues%rowtype; product public.products%rowtype;
 lot record; need numeric; take numeric; part_cost numeric; movement uuid; charged numeric;
begin
 if new.state->'jobs' is not distinct from old.state->'jobs' then return new; end if;
 new_jobs:=case when jsonb_typeof(new.state->'jobs')='array' then new.state->'jobs' else '[]'::jsonb end;
 select coalesce(jsonb_object_agg(x->>'id',x),'{}') into old_jobs from
 jsonb_array_elements(case when jsonb_typeof(old.state->'jobs')='array' then old.state->'jobs' else '[]'::jsonb end) x where x->>'id' is not null;
 if exists (
  select 1 from jsonb_each(old_jobs) prior
  where prior.value->'stockReceiptVersion'='1'::jsonb
   and not exists(select 1 from jsonb_array_elements(new_jobs) x where x->>'id'=prior.key)
 ) then raise exception 'A repair with issued stock cannot be removed'; end if;
 if exists (
  select 1 from jsonb_array_elements(new_jobs) x
  where x->>'id' is not null group by x->>'id'
  having count(*)>1 and bool_or(x->'stockReceiptVersion'='1'::jsonb)
 ) then raise exception 'Duplicate repair part ticket';end if;
 for j,idx in select x,(ord-1)::text from jsonb_array_elements(new_jobs) with ordinality q(x,ord) loop
  job_key:=j->>'id'; prev:=old_jobs->job_key;
  if j=prev then continue; end if;
  if prev->'stockReceiptVersion'='1'::jsonb then
   if j->'stockReceiptVersion' is distinct from '1'::jsonb then raise exception 'Repair part receipt must be retained';end if;
   if prev->>'status'='Delivered' and prev->'finalCharge' is not null and
      jsonb_build_array(prev->'status',prev->'advance',prev->'advancePaymentMethod',prev->'deliveredDate',prev->'finalCharge',prev->'deliveryPaymentMethod')
      is distinct from jsonb_build_array(j->'status',j->'advance',j->'advancePaymentMethod',j->'deliveredDate',j->'finalCharge',j->'deliveryPaymentMethod') then
      raise exception 'Delivered repair receipt is financially closed';
   end if;
  end if;
  if j->'stockReceiptVersion' is distinct from '1'::jsonb then continue; end if;
  if job_key is null or job_key !~ '^job_[0-9a-fA-F-]{36}$' or
     jsonb_typeof(j->'sparePartsDeducted') is distinct from 'array' or jsonb_array_length(j->'sparePartsDeducted')<>1 then
   raise exception 'Invalid repair part receipt';
  end if;
  part:=j->'sparePartsDeducted'->0; unit_id:=nullif(part->>'imei','');
  if part->'qty' is distinct from '1'::jsonb or nullif(part->>'productId','') is null then raise exception 'Invalid repair part quantity or product';end if;
  select * into issue from ds_recovery.repair_part_issues where store_id=new.store_id and job_id=job_key;
  if found then
    if issue.client_product is distinct from part->>'productId' or issue.imei is distinct from unit_id then raise exception 'Repair stock receipt conflicts with the original';end if;
  else
   if prev is not null then raise exception 'Historical repair requires inventory reconciliation';end if;
   if auth.uid() is null or new.store_id is distinct from public.my_store_id() or public.current_account_allowed() is not true then raise exception 'Not authorized to issue repair parts';end if;
   select * into strict product from public.products p where p.store_id=new.store_id and
     (p.client_id=part->>'productId' or p.id::text=part->>'productId' or (p.client_id is null and p.sku=nullif(part->>'sku',''))) for update;
   if product.stock_qty<1 then raise exception 'Repair spare is out of stock';end if;
   select x into old_product from jsonb_array_elements(case when jsonb_typeof(old.state->'products')='array' then old.state->'products' else '[]'::jsonb end) x where (x->>'id'=part->>'productId' or (nullif(x->>'sku','') is not null and x->>'sku'=product.sku)) limit 1;
   if unit_id is not null or product.is_mobile_phone or jsonb_array_length(case when jsonb_typeof(old_product->'units')='array' then old_product->'units' else '[]'::jsonb end)>0 then
    if unit_id is null or not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(old_product->'units')='array' then old_product->'units' else '[]'::jsonb end) u where u->>'imei1'=unit_id and u->>'status'='In Stock') then
     raise exception 'Selected repair unit is unavailable in synchronized stock';end if;
    perform pg_advisory_xact_lock(hashtextextended('repair-unit:'||new.store_id||':'||unit_id,0));
    if exists(select 1 from ds_recovery.sale_imei_reservations where store_id=new.store_id and imei=unit_id and released_at is null) then raise exception 'Repair unit already reserved for a sale';end if;
   end if;
   need:=1; part_cost:=0;
   for lot in select id,remaining_qty,purchase_price from public.stock_batches
      where store_id=new.store_id and product_id=product.id and remaining_qty>0 order by created_at,id for update loop
    take:=least(need,lot.remaining_qty);
    if lot.purchase_price is null then raise exception 'Verify repair spare purchase cost before issuing';end if;
    part_cost:=part_cost+take*lot.purchase_price;
    update public.stock_batches set remaining_qty=remaining_qty-take where id=lot.id;
    need:=need-take; exit when need=0;
   end loop;
   if need<>0 then raise exception 'Reconcile repair spare FIFO quantity';end if;
   update public.products set stock_qty=stock_qty-1 where id=product.id and store_id=new.store_id;
   insert into public.stock_movements(store_id,product_id,movement_type,quantity,reference,created_by,idempotency_key)
   values(new.store_id,product.id,'repair_issue',-1,coalesce(j->>'jobNo',job_key),auth.uid(),'repair-part:'||job_key) returning id into movement;
   insert into ds_recovery.repair_part_issues(store_id,job_id,client_product,product_id,imei,cost_amount,movement_id)
   values(new.store_id,job_key,part->>'productId',product.id,unit_id,round(part_cost,2),movement) returning * into issue;
  end if;
  -- Derive private cost from the server receipt even when staff cannot read it.
  j:=jsonb_set(j,'{sparePartsDeducted,0,costPrice}',to_jsonb(issue.cost_amount));
  j:=jsonb_set(j,'{partsCostTotal}',to_jsonb(issue.cost_amount));
  charged:=case when j->>'status'='Delivered' then (j->>'finalCharge')::numeric else (j->>'estCost')::numeric end;
  if charged is not null then j:=jsonb_set(j,'{laborProfit}',to_jsonb(round(charged-issue.cost_amount-coalesce((j->>'otherCost')::numeric,0),2)));end if;
  new.state:=jsonb_set(new.state,array['jobs',idx],j);
 end loop;
 return new;
end $$;
revoke all on function ds_recovery.sync_repair_part_issues() from public,anon,authenticated;
-- Store creation has no retail transactions. Both scoped saves UPDATE the versioned row.
create trigger sync_repair_part_issues before update of state on public.store_state
for each row execute function ds_recovery.sync_repair_part_issues();
