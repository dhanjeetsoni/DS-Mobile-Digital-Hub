-- Stock damage consumes authoritative lots and persists its loss in one transaction.
create function public.record_stock_damage(
  p_store_id uuid, p_product_id text, p_expected_stock numeric, p_quantity numeric,
  p_imei text, p_reason text, p_notes text, p_operation_id uuid
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  shop public.store_state%rowtype;
  product public.products%rowtype;
  item jsonb;
  available_units jsonb;
  unit_record jsonb;
  entry jsonb;
  lot record;
  layers jsonb:='[]'::jsonb;
  mirror_batches jsonb;
  snapshot jsonb;
  left_to_remove numeric:=p_quantity;
  take numeric;
  loss numeric:=0;
  unit_cost numeric;
  quantity_after numeric;
  local_id text;
  stamp timestamptz:=now();
  shop_time timestamp:=stamp at time zone 'Asia/Kolkata';
  version_after bigint;
begin
  if auth.uid() is null or not public.current_account_allowed() or not exists(
    select from public.profiles where id=auth.uid() and store_id=p_store_id and role in ('owner','manager')
  ) then raise exception 'Owner access required'; end if;
  if p_operation_id is null or nullif(btrim(p_product_id),'') is null
    or p_quantity is null or p_quantity<=0 or p_quantity>100000000 or p_quantity<>round(p_quantity,2)
    or p_expected_stock is null or p_expected_stock<0 or p_expected_stock::text in ('NaN','Infinity','-Infinity')
    or nullif(btrim(p_reason),'') is null or length(p_reason)>120 or length(coalesce(p_notes,''))>600
    or (p_imei is not null and (p_imei !~ '^[0-9]{15}$' or p_quantity<>1))
  then raise exception 'Invalid damage record'; end if;

  select * into shop from public.store_state where store_id=p_store_id for update;
  if not found then raise exception 'Shop snapshot unavailable'; end if;
  select x into entry from jsonb_array_elements(coalesce(shop.state->'stockAdjustments','[]'::jsonb)) x
    where x->>'id'=p_operation_id::text and x->>'kind'='damage';
  if found then
    if (entry->>'requestProductId') is distinct from p_product_id
      or (entry->>'delta')::numeric is distinct from -p_quantity
      or (entry->>'imei') is distinct from p_imei
      or (entry->>'reason') is distinct from btrim(p_reason)
      or (entry->>'notes') is distinct from btrim(coalesce(p_notes,''))
    then raise exception 'Damage reference already used with different details'; end if;
    return jsonb_build_object('entry',entry,'version',shop.version);
  end if;

  select p.* into strict product from public.products p
    where p.store_id=p_store_id and (p.client_id=p_product_id or p.id::text=p_product_id) for update;
  if product.stock_qty is distinct from p_expected_stock then raise exception 'STOCK_CHANGED: refresh and select the product again'; end if;
  if product.stock_qty<p_quantity then raise exception 'Only sellable stock can be written off'; end if;
  if product.pending_cost is true or product.review_status='pending_review' then raise exception 'Verify the product purchase cost first'; end if;

  select x into item from jsonb_array_elements(coalesce(shop.state->'products','[]'::jsonb)) x
    where x->>'id' in (product.client_id,product.id::text) limit 1;
  local_id:=coalesce(item->>'id',product.client_id,product.id::text);
  if item is null then
    item:=jsonb_build_object('id',local_id,'name',product.model,'sku',product.sku,
      'brand',product.brand,'category',product.category,'photo',coalesce(product.photo,''),
      'purchasePrice',product.cost_price,'sellingPrice',product.selling_price,'minStock',product.min_stock,
      'isMobilePhone',product.is_mobile_phone,'reviewStatus',product.review_status,'createdAt',product.created_at);
  end if;
  select coalesce(jsonb_agg(u),'[]'::jsonb) into available_units
  from jsonb_array_elements(coalesce(item->'units','[]'::jsonb)) u
  where u->>'status'='In Stock' and not exists(
    select from ds_recovery.sale_imei_reservations sold where sold.store_id=p_store_id
      and sold.imei=u->>'imei1' and sold.released_at is null
  );
  if p_imei is not null then
    select u into unit_record from jsonb_array_elements(available_units) u where u->>'imei1'=p_imei;
    if not found then raise exception 'The selected IMEI is no longer sellable stock'; end if;
    unit_cost:=(unit_record->>'costPrice')::numeric;
    if unit_cost is null then raise exception 'Verify the original purchase cost of this IMEI first'; end if;
    if unit_cost<0 or unit_cost::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid purchase cost for this IMEI'; end if;
  elsif p_quantity>product.stock_qty-jsonb_array_length(available_units) then
    raise exception 'Select the damaged IMEI for tracked stock';
  end if;

  for lot in select b.id,b.remaining_qty,b.purchase_price
    from public.stock_batches b where b.store_id=p_store_id and b.product_id=product.id and b.remaining_qty>0
      and (unit_cost is null or b.purchase_price=unit_cost)
    order by b.created_at,b.id for update
  loop
    exit when left_to_remove<=0;
    if lot.purchase_price is null or lot.purchase_price<0 or lot.purchase_price::text in ('NaN','Infinity','-Infinity')
      then raise exception 'Verify the original purchase cost for the stock lot'; end if;
    take:=least(lot.remaining_qty,left_to_remove);
    update public.stock_batches set remaining_qty=remaining_qty-take where id=lot.id;
    layers:=layers||jsonb_build_array(jsonb_build_object('batchId',lot.id,'qty',take,'purchasePrice',lot.purchase_price));
    loss:=loss+take*lot.purchase_price;
    left_to_remove:=left_to_remove-take;
  end loop;
  if left_to_remove>0 then raise exception 'Stock lot quantity or original cost needs reconciliation'; end if;
  quantity_after:=product.stock_qty-p_quantity;
  update public.products set stock_qty=quantity_after,updated_at=stamp where id=product.id;

  if p_imei is not null then
    item:=jsonb_set(item,'{units}',(
      select jsonb_agg(case when u->>'imei1'=p_imei then u||jsonb_build_object('status','Damaged') else u end order by n)
      from jsonb_array_elements(item->'units') with ordinality q(u,n)
    ),true);
  end if;
  item:=item||jsonb_build_object('stock',quantity_after,'updatedAt',stamp);
  select coalesce(jsonb_agg(x order by n) filter(where x->>'id'<>local_id),'[]'::jsonb)||jsonb_build_array(item)
    into snapshot from jsonb_array_elements(coalesce(shop.state->'products','[]'::jsonb)) with ordinality q(x,n);
  snapshot:=shop.state||jsonb_build_object('products',snapshot);
  if p_imei is not null then
    snapshot:=snapshot||jsonb_build_object('imeiRegistry',(
      select coalesce(jsonb_agg(case when u->>'productId'=local_id and u->>'imei1'=p_imei
        then u||jsonb_build_object('status','Damaged') else u end order by n),'[]'::jsonb)
      from jsonb_array_elements(coalesce(shop.state->'imeiRegistry','[]'::jsonb)) with ordinality q(u,n)
    ));
  end if;

  -- Refresh this product's local FIFO mirror from the authoritative inventory.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',b.id,'productId',local_id,'qty',b.qty,'remainingQty',b.remaining_qty,'purchasePrice',b.purchase_price,
    'date',(b.created_at at time zone 'Asia/Kolkata')::date,'createdAt',b.created_at,
    'supplier','','source',b.source,'ref',b.ref
  ) order by b.created_at,b.id),'[]'::jsonb)
  into mirror_batches from public.stock_batches b
  where b.store_id=p_store_id and b.product_id=product.id and b.remaining_qty>0;
  snapshot:=snapshot||jsonb_build_object('stockBatches',(
    select coalesce(jsonb_agg(x order by n) filter(where x->>'productId' not in (local_id,product.id::text)),'[]'::jsonb)||mirror_batches
    from jsonb_array_elements(coalesce(shop.state->'stockBatches','[]'::jsonb)) with ordinality q(x,n)
  ));
  entry:=jsonb_build_object('id',p_operation_id,'kind','damage','requestProductId',p_product_id,
    'productId',local_id,'productName',product.model,'sku',product.sku,
    'previousStock',product.stock_qty,'newStock',quantity_after,'delta',-p_quantity,'imei',p_imei,
    'costAmount',round(loss,2),'batchConsumption',layers,'reason',btrim(p_reason),'notes',btrim(coalesce(p_notes,'')),
    'date',shop_time::date,'time',to_char(shop_time,'HH24:MI'),'createdAt',stamp);
  insert into public.stock_movements(store_id,product_id,movement_type,quantity,reference,created_by,idempotency_key)
    values(p_store_id,product.id,'adjustment',-p_quantity,'Damage · '||btrim(p_reason),auth.uid(),'damage:'||p_operation_id);
  snapshot:=snapshot||jsonb_build_object('stockAdjustments',coalesce(shop.state->'stockAdjustments','[]'::jsonb)||jsonb_build_array(entry));
  version_after:=public.save_store_state(snapshot,shop.version);
  insert into public.audit_logs(store_id,user_id,action,details)
    values(p_store_id,auth.uid(),'stock_damage',jsonb_build_object('id',p_operation_id,'productId',product.id,'quantity',p_quantity,'costAmount',round(loss,2)));
  return jsonb_build_object('entry',entry,'version',version_after);
end $$;
revoke all on function public.record_stock_damage(uuid,text,numeric,numeric,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.record_stock_damage(uuid,text,numeric,numeric,text,text,text,uuid) to authenticated;

-- Staff must neither receive the write-off ledger nor overwrite it by
-- submitting a snapshot from an older app.
do $patch$
declare source text; anchor text;
begin
  select pg_get_functiondef('public.project_staff_state(jsonb)'::regprocedure) into strict source;
  anchor:='  return ds_recovery.strip_private_costs(';
  if strpos(source,anchor)=0 then raise exception 'Staff projection anchor missing'; end if;
  execute replace(source,anchor,$c$  v_state:=jsonb_set(v_state,'{stockAdjustments}',coalesce((select jsonb_agg(x order by n)
    from jsonb_array_elements(coalesce(v_state->'stockAdjustments','[]'::jsonb)) with ordinality a(x,n)
    where x->>'kind' is distinct from 'damage'),'[]'::jsonb),true);
$c$||anchor);
  select pg_get_functiondef('public.save_store_state_for_user(jsonb,bigint)'::regprocedure) into strict source;
  anchor:='  if p_expected_version is null then';
  if strpos(source,anchor)=0 then raise exception 'Staff save anchor missing'; end if;
  execute replace(source,anchor,$c$  v_state:=jsonb_set(v_state,'{stockAdjustments}',(
    select coalesce(jsonb_agg(x order by seq,n),'[]'::jsonb) from (
      select x,n,1 seq from jsonb_array_elements(coalesce(v_state->'stockAdjustments','[]'::jsonb)) with ordinality a(x,n)
        where x->>'kind' is distinct from 'damage'
      union all
      select x,n,2 seq from jsonb_array_elements(coalesce(v_current->'stockAdjustments','[]'::jsonb)) with ordinality a(x,n)
        where x->>'kind'='damage'
    ) entries
  ),true);
$c$||anchor);
end $patch$;

-- Older clients can still correct invoices. For the full-return workflow,
-- verify the recorded refund against the relational receipt before restocking.
do $patch$
declare source text; anchor text;
begin
  select pg_get_functiondef('public.commit_invoice_correction(uuid,text,text,text,text,jsonb,bigint,text,numeric,numeric)'::regprocedure) into strict source;
  anchor:='  IF v_candidate->>''status'' IS DISTINCT FROM ''Cancelled'' THEN RAISE EXCEPTION ''Correction snapshot status mismatch''; END IF;';
  if strpos(source,anchor)=0 then raise exception 'Invoice cancellation anchor missing'; end if;
  execute replace(source,anchor,anchor||chr(10)||$c$  IF v_candidate ? 'cancelRefund' THEN
   IF jsonb_typeof(v_candidate->'cancelRefund') is distinct from 'object'
      OR jsonb_typeof(v_candidate#>'{cancelRefund,amount}') is distinct from 'number'
      OR (v_candidate#>>'{cancelRefund,amount}')::numeric is distinct from v_sale.amount_paid
      OR (v_candidate#>>'{cancelRefund,date}') is distinct from ((now() at time zone 'Asia/Kolkata')::date)::text
      OR (CASE WHEN v_sale.amount_paid>0
        THEN coalesce(v_candidate#>>'{cancelRefund,method}','') NOT IN ('Cash','UPI','Card','Bank Transfer')
        ELSE (v_candidate#>>'{cancelRefund,method}') is distinct from 'None' END)
   THEN RAISE EXCEPTION 'Invoice refund does not match the recorded payment'; END IF;
  END IF;$c$);
end $patch$;
