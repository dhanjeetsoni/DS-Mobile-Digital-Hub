-- Revalue an explicitly selected cost group of sellable inventory. Move its
-- unconsumed quantity into replacement lots at the same FIFO dates and leave
-- original sale records and batch cost evidence intact.
create function ds_recovery.correct_on_hand_stock_cost(
  p_store_id uuid,p_product_id text,p_expected_version bigint,p_expected_stock numeric,p_expected_qty numeric,
  p_old_cost numeric,p_expected_catalog_cost numeric,p_new_cost numeric,p_selling_price numeric,p_confidential_price numeric
) returns jsonb language plpgsql set search_path='' as $$
declare
  shop public.store_state%rowtype;
  product public.products%rowtype;
  item jsonb;
  snapshot jsonb;
  mirror jsonb;
  local_id text;
  total_qty numeric;
  target_qty numeric;
  tracked_count integer;
  affected_imeis text[];
  lot record;
  replacement_id uuid;
  touched jsonb:='[]'::jsonb;
  stamp timestamptz:=now();
  saved_version bigint;
begin
  if p_expected_version is null or p_expected_stock is null or p_expected_qty is null
    or p_expected_stock<=0 or p_expected_qty<=0 or p_expected_qty>p_expected_stock
    or p_new_cost is null or p_new_cost<=0 or p_new_cost<>round(p_new_cost,2)
    or p_selling_price is null or p_selling_price<=0 or p_new_cost is not distinct from p_old_cost
    or p_confidential_price<0 or (p_confidential_price>0 and (p_confidential_price<p_new_cost or p_confidential_price>p_selling_price))
    or exists(select from unnest(array[p_expected_stock,p_expected_qty,p_old_cost,p_new_cost,p_selling_price,p_confidential_price]) n
      where n::text in ('NaN','Infinity','-Infinity'))
  then raise exception 'Invalid stock cost correction'; end if;

  select * into shop from public.store_state where store_id=p_store_id for update;
  if shop.version is distinct from p_expected_version then raise exception 'VERSION_CONFLICT: refresh the product'; end if;
  select p.* into strict product from public.products p
    where p.store_id=p_store_id and (p.client_id=p_product_id or p.id::text=p_product_id) for update;
  if product.stock_qty is distinct from p_expected_stock or product.cost_price is distinct from p_expected_catalog_cost
  then raise exception 'STOCK_CHANGED: reopen the product before adjusting cost'; end if;
  if product.review_status='pending_review' then raise exception 'Use stock verification to set the pending purchase cost'; end if;

  select x into item from jsonb_array_elements(coalesce(shop.state->'products','[]'::jsonb)) x
    where x->>'id' in (product.client_id,product.id::text) limit 1;
  if item is null then raise exception 'Sync this product before correcting stock cost'; end if;
  local_id:=item->>'id';

  select coalesce(sum(b.remaining_qty),0),
    coalesce(sum(b.remaining_qty) filter(where b.purchase_price is not distinct from p_old_cost),0)
    into total_qty,target_qty from public.stock_batches b
    where b.store_id=p_store_id and b.product_id=product.id and b.remaining_qty>0;
  if total_qty<>product.stock_qty or target_qty<>p_expected_qty
  then raise exception 'STOCK_CHANGED: verify the remaining stock and purchase costs'; end if;

  -- Keep any selected IMEI costs and the available cost layers consistent.
  select count(*),coalesce(array_agg(u->>'imei1') filter(where
      (case when jsonb_typeof(u->'costPrice')='number' then (u->>'costPrice')::numeric end) is not distinct from p_old_cost),'{}'::text[])
    into tracked_count,affected_imeis
    from jsonb_array_elements(case when jsonb_typeof(item->'units')='array' then item->'units' else '[]'::jsonb end) u
    where u->>'status'='In Stock' and nullif(u->>'imei1','') is not null
      and not exists(select from ds_recovery.sale_imei_reservations r
        where r.store_id=p_store_id and r.imei=u->>'imei1' and r.released_at is null);
  if cardinality(affected_imeis)>target_qty or target_qty>total_qty-tracked_count+cardinality(affected_imeis)
  then raise exception 'STOCK_CHANGED: reconcile the IMEI cost layers'; end if;

  for lot in select b.id,b.created_at,b.remaining_qty from public.stock_batches b
    where b.store_id=p_store_id and b.product_id=product.id and b.remaining_qty>0
      and b.purchase_price is not distinct from p_old_cost
    order by b.created_at,b.id for update
  loop
    update public.stock_batches set remaining_qty=0 where id=lot.id;
    insert into public.stock_batches(store_id,product_id,qty,remaining_qty,purchase_price,source,ref,created_at)
      values(p_store_id,product.id,lot.remaining_qty,lot.remaining_qty,p_new_cost,'cost_correction',lot.id::text,lot.created_at)
      returning id into replacement_id;
    touched:=touched||jsonb_build_array(jsonb_build_object('oldLotId',lot.id,'newLotId',replacement_id,'qty',lot.remaining_qty));
  end loop;

  update public.products
    set cost_price=p_new_cost,pending_cost=false,selling_price=p_selling_price,
      confidential_price=p_confidential_price,updated_at=stamp
    where id=product.id;

  if cardinality(affected_imeis)>0 then
    item:=jsonb_set(item,'{units}',(select jsonb_agg(
      case when u->>'status'='In Stock' and u->>'imei1'=any(affected_imeis)
        then u||jsonb_build_object('costPrice',p_new_cost) else u end order by n)
      from jsonb_array_elements(item->'units') with ordinality j(u,n)));
  end if;
  item:=item||jsonb_build_object('purchasePrice',p_new_cost,'pendingCost',false,'stock',product.stock_qty,
    'sellingPrice',p_selling_price,'confidentialPrice',p_confidential_price);
  snapshot:=jsonb_set(shop.state,'{products}',(select jsonb_agg(
    case when x->>'id'=local_id then item else x end order by n)
    from jsonb_array_elements(shop.state->'products') with ordinality j(x,n)));
  if cardinality(affected_imeis)>0 then
    snapshot:=jsonb_set(snapshot,'{imeiRegistry}',(
      select coalesce(jsonb_agg(case when u->>'productId' in (local_id,product.id::text)
        and u->>'status'='In Stock' and u->>'imei1'=any(affected_imeis)
        then u||jsonb_build_object('costPrice',p_new_cost) else u end order by n),'[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(snapshot->'imeiRegistry')='array'
        then snapshot->'imeiRegistry' else '[]'::jsonb end) with ordinality j(u,n)
    ));
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.id,'productId',local_id,'qty',b.qty,'remainingQty',b.remaining_qty,'purchasePrice',b.purchase_price,
    'date',(b.created_at at time zone 'Asia/Kolkata')::date,'createdAt',b.created_at,
    'supplier','','source',b.source,'ref',b.ref) order by b.created_at,b.id),'[]'::jsonb) into mirror
    from public.stock_batches b where b.store_id=p_store_id and b.product_id=product.id and b.remaining_qty>0;
  snapshot:=jsonb_set(snapshot,'{stockBatches}',(
    select coalesce(jsonb_agg(x order by n) filter (where x->>'productId' not in (local_id,product.id::text)),'[]'::jsonb)||mirror
    from jsonb_array_elements(coalesce(snapshot->'stockBatches','[]'::jsonb)) with ordinality j(x,n)
  ));

  update public.store_state set state=snapshot,version=version+1,updated_at=stamp,updated_by=auth.uid()
    where store_id=p_store_id returning version into saved_version;
  insert into public.audit_logs(store_id,user_id,action,details)
    values(p_store_id,auth.uid(),'stock_cost_correction',jsonb_build_object(
      'productId',product.id,'qty',target_qty,'oldUnitCost',p_old_cost,'newUnitCost',p_new_cost,'lots',touched));
  return jsonb_build_object('state',snapshot,'version',saved_version);
end $$;
revoke all on function ds_recovery.correct_on_hand_stock_cost(uuid,text,bigint,numeric,numeric,numeric,numeric,numeric,numeric,numeric)
  from public,anon,authenticated;

create function public.correct_on_hand_stock_cost(
  p_store_id uuid,p_product_id text,p_expected_version bigint,p_expected_stock numeric,p_expected_qty numeric,
  p_old_cost numeric,p_expected_catalog_cost numeric,p_new_cost numeric,p_selling_price numeric,p_confidential_price numeric
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not public.current_account_allowed() or not exists(
    select from public.profiles where id=auth.uid() and store_id=p_store_id and role in ('owner','manager')
  ) then raise exception 'Owner access required' using errcode='42501'; end if;
  return ds_recovery.correct_on_hand_stock_cost(
    p_store_id,p_product_id,p_expected_version,p_expected_stock,p_expected_qty,p_old_cost,p_expected_catalog_cost,
    p_new_cost,p_selling_price,p_confidential_price
  );
end $$;
revoke all on function public.correct_on_hand_stock_cost(uuid,text,bigint,numeric,numeric,numeric,numeric,numeric,numeric,numeric)
  from public,anon,authenticated;
grant execute on function public.correct_on_hand_stock_cost(uuid,text,bigint,numeric,numeric,numeric,numeric,numeric,numeric,numeric)
  to authenticated;
