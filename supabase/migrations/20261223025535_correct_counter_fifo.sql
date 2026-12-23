-- Preserve the lots actually consumed by checkout. Costs stay in the private
-- schema and the sale and its FIFO evidence commit in the same transaction.
create table ds_recovery.sale_item_fifo (
  sale_item_id uuid primary key references public.sale_items(id) on delete cascade,
  layers jsonb not null
);
alter table ds_recovery.sale_item_fifo enable row level security;
revoke all on ds_recovery.sale_item_fifo from public, anon, authenticated;

do $patch$
declare
  definition text;
  anchor text;
begin
  definition:=pg_get_functiondef('public.atomic_complete_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb)'::regprocedure);
  anchor:='  v_line_cost numeric;';
  if strpos(definition,anchor)=0 then raise exception 'Sale FIFO declaration missing'; end if;
  definition:=replace(definition,anchor,anchor||chr(10)||'  v_layers jsonb; v_sale_item_id uuid;');
  anchor:='    v_line_cost := 0;';
  if strpos(definition,anchor)=0 then raise exception 'Sale FIFO initialization missing'; end if;
  definition:=replace(definition,anchor,anchor||chr(10)||'    v_layers := ''[]''::jsonb;');
  anchor:='      v_line_cost := v_line_cost + (v_take * v_batch.purchase_price);';
  if strpos(definition,anchor)=0 then raise exception 'Sale FIFO allocation missing'; end if;
  definition:=replace(definition,anchor,anchor||chr(10)||$capture$
      v_layers := v_layers || jsonb_build_array(jsonb_build_object(
        'batchId',v_batch.id,'createdAt',v_batch.created_at,'qty',v_take,'purchasePrice',v_batch.purchase_price
      ));$capture$);
  anchor:=$end$    );
  end loop;

  insert into public.invoices$end$;
  if strpos(definition,anchor)=0 then raise exception 'Sale item insertion end missing'; end if;
  execute replace(definition,anchor,$capture$    ) returning id into v_sale_item_id;
    if v_line_cost is not null then
      insert into ds_recovery.sale_item_fifo(sale_item_id,layers) values(v_sale_item_id,v_layers);
    end if;
  end loop;

  insert into public.invoices$capture$);
end $patch$;

-- For historical invoices, use the locked pre-cancellation snapshot when its
-- recorded quantities and cost reconcile to the relational sale. The average
-- is the last resort for records whose original layers were never saved.
create function ds_recovery.restore_cancelled_sale_inventory(
  p_store uuid, p_sale uuid, p_invoice text, p_original jsonb, p_snapshot jsonb
) returns jsonb language plpgsql set search_path='' as $$
declare
  product_line record;
  original_items jsonb;
  restored_layers jsonb;
  mirror jsonb;
  local_id text;
  new_qty numeric;
begin
  if exists(
    select from public.sale_items i where i.sale_id=p_sale and i.product_id is not null
      and not exists(select from public.products p where p.id=i.product_id and p.store_id=p_store)
  ) then raise exception 'Invoice product missing'; end if;

  select coalesce(s->'items','[]'::jsonb) into original_items
    from jsonb_array_elements(coalesce(p_original->'sales','[]'::jsonb)) s
    join public.sales sale on sale.id=p_sale and sale.store_id=p_store
    where s->>'invoiceNo'=sale.invoice_no or s->>'syncOperationId'=sale.idempotency_key
    order by (s->>'syncOperationId'=sale.idempotency_key) desc nulls last
    limit 1;

  for product_line in
    select p.id,p.client_id,qty.quantity,qty.cost,qty.item_count
    from public.products p
    join (
      select product_id,sum(quantity) quantity,round(sum(quantity*cost_price),2) cost,count(*) item_count
      from public.sale_items where sale_id=p_sale and product_id is not null group by product_id
    ) qty on qty.product_id=p.id
    where p.store_id=p_store
    order by p.id for update of p
  loop
    local_id:=coalesce((select x->>'id' from jsonb_array_elements(coalesce(p_snapshot->'products','[]'::jsonb)) x
      where x->>'id' in (product_line.client_id,product_line.id::text) limit 1),product_line.client_id,product_line.id::text);

    select jsonb_agg(l order by l->>'createdAt',l->>'batchId',n) into restored_layers
      from public.sale_items item join ds_recovery.sale_item_fifo f on f.sale_item_id=item.id
      cross join lateral jsonb_array_elements(f.layers) with ordinality j(l,n)
      where item.sale_id=p_sale and item.product_id=product_line.id
        and (select count(*) from public.sale_items i join ds_recovery.sale_item_fifo f on f.sale_item_id=i.id
          where i.sale_id=p_sale and i.product_id=product_line.id)=product_line.item_count;

    if restored_layers is null then
      with recorded as (
        select l,i,n,
          case when jsonb_typeof(l->'qty')='number' then (l->>'qty')::numeric end qty,
          case when jsonb_typeof(l->'purchasePrice')='number' then (l->>'purchasePrice')::numeric end cost
        from jsonb_array_elements(case when jsonb_typeof(original_items)='array' then original_items else '[]'::jsonb end)
          with ordinality items(line,i)
        cross join lateral jsonb_array_elements(case when jsonb_typeof(line->'batchConsumption')='array'
          then line->'batchConsumption' else '[]'::jsonb end) with ordinality lots(l,n)
        where line->>'productId' in (local_id,product_line.client_id,product_line.id::text)
      )
      select jsonb_agg(l order by i,n) into restored_layers from recorded
        having bool_and(qty is not null and qty>0 and cost is not null and cost>=0)
          and sum(qty)=product_line.quantity and round(sum(qty*cost),2)=product_line.cost;
    end if;

    if restored_layers is null then
      -- Staff snapshots often omit costs. Reservations can identify all of
      -- the original devices for a legacy serialized invoice.
      with devices as (
        select case when jsonb_typeof(u->'costPrice')='number' then (u->>'costPrice')::numeric end cost,r.imei
        from ds_recovery.sale_imei_reservations r
        join lateral (
          select u from jsonb_array_elements(coalesce(p_original->'products','[]'::jsonb)) p
          cross join lateral jsonb_array_elements(case when jsonb_typeof(p->'units')='array' then p->'units' else '[]'::jsonb end) u
          where p->>'id' in (local_id,product_line.client_id,product_line.id::text) and u->>'imei1'=r.imei
          limit 1
        ) unit on true
        where r.store_id=p_store and r.sale_id=p_sale and r.product_id=product_line.id and r.released_at is null
      )
      select jsonb_agg(jsonb_build_object('qty',1,'purchasePrice',cost) order by imei)
        into restored_layers from devices
        having count(*)=product_line.quantity and bool_and(cost is not null and cost>=0)
          and round(sum(cost),2)=product_line.cost;
    end if;

    if restored_layers is null then
      select jsonb_agg(jsonb_build_object('qty',quantity,'purchasePrice',cost_price) order by id) into restored_layers
        from public.sale_items where sale_id=p_sale and product_id=product_line.id;
    end if;

    update public.products set stock_qty=stock_qty+product_line.quantity,updated_at=now()
      where id=product_line.id and store_id=p_store returning stock_qty into new_qty;
    insert into public.stock_batches(store_id,product_id,qty,remaining_qty,purchase_price,source,ref,created_at)
      select p_store,product_line.id,(l->>'qty')::numeric,(l->>'qty')::numeric,(l->>'purchasePrice')::numeric,
        'sale_cancel',p_invoice,now()+n*interval '1 microsecond'
      from jsonb_array_elements(restored_layers) with ordinality j(l,n);
    insert into public.stock_movements(store_id,product_id,movement_type,quantity,reference,created_by)
      select p_store,product_line.id,'sale_cancel',quantity,p_invoice,auth.uid()
      from public.sale_items where sale_id=p_sale and product_id=product_line.id order by id;

    select coalesce(jsonb_agg(jsonb_build_object(
      'id',b.id,'productId',local_id,'qty',b.qty,'remainingQty',b.remaining_qty,'purchasePrice',b.purchase_price,
      'date',(b.created_at at time zone 'Asia/Kolkata')::date,'createdAt',b.created_at,
      'supplier','','source',b.source,'ref',b.ref
    ) order by b.created_at,b.id),'[]'::jsonb) into mirror
      from public.stock_batches b where b.store_id=p_store and b.product_id=product_line.id and b.remaining_qty>0;
    p_snapshot:=p_snapshot||jsonb_build_object(
      'stockBatches',(select coalesce(jsonb_agg(x order by n) filter (where x->>'productId' not in (local_id,product_line.id::text)),'[]'::jsonb)||mirror
        from jsonb_array_elements(coalesce(p_snapshot->'stockBatches','[]'::jsonb)) with ordinality j(x,n)),
      'products',(select coalesce(jsonb_agg(case when x->>'id'=local_id then x||jsonb_build_object('stock',new_qty) else x end order by n),'[]'::jsonb)
        from jsonb_array_elements(coalesce(p_snapshot->'products','[]'::jsonb)) with ordinality j(x,n))
    );
  end loop;
  return p_snapshot;
end $$;
revoke all on function ds_recovery.restore_cancelled_sale_inventory(uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;

do $patch$
declare
  definition text;
  start_at integer;
  end_at integer;
  start_anchor constant text:='  FOR line IN SELECT product_id,quantity,cost_price FROM public.sale_items';
  end_anchor constant text:='  UPDATE public.sales SET status=''Cancelled''';
begin
  definition:=pg_get_functiondef('public.commit_invoice_correction(uuid,text,text,text,text,jsonb,bigint,text,numeric,numeric)'::regprocedure);
  start_at:=strpos(definition,start_anchor);
  end_at:=strpos(definition,end_anchor);
  if start_at=0 or end_at<=start_at then raise exception 'Invoice cancellation stock anchors missing'; end if;
  execute left(definition,start_at-1)||
    '  p_state:=ds_recovery.restore_cancelled_sale_inventory(p_store_id,v_sale.id,v_sale.invoice_no,v_state.state,p_state);'||chr(10)||
    substr(definition,end_at);
end $patch$;

-- Keep the original bigint RPC for installed old clients. Updated devices use
-- the exact saved snapshot without a second request or a guessed FIFO mirror.
create function public.commit_invoice_correction_result(
  p_store_id uuid,p_invoice_no text,p_operation_id text,p_action text,p_note text,
  p_state jsonb,p_expected_version bigint,p_payment_method text,p_amount_paid numeric,p_due_amount numeric
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  saved_version bigint;
  saved_state jsonb;
begin
  saved_version:=public.commit_invoice_correction(p_store_id,p_invoice_no,p_operation_id,p_action,p_note,
    p_state,p_expected_version,p_payment_method,p_amount_paid,p_due_amount);
  select state into strict saved_state from public.store_state where store_id=p_store_id and version=saved_version;
  return jsonb_build_object('version',saved_version,'state',saved_state);
end $$;
revoke all on function public.commit_invoice_correction_result(uuid,text,text,text,text,jsonb,bigint,text,numeric,numeric) from public,anon;
grant execute on function public.commit_invoice_correction_result(uuid,text,text,text,text,jsonb,bigint,text,numeric,numeric) to authenticated;

do $patch$
declare
  definition text;
  anchor text;
begin
  definition:=pg_get_functiondef('public.record_stock_damage(uuid,text,numeric,numeric,text,text,text,uuid)'::regprocedure);
  anchor:='  unit_cost numeric;';
  if strpos(definition,anchor)=0 then raise exception 'Stock damage declaration missing'; end if;
  definition:=replace(definition,anchor,anchor||chr(10)||$reserve$
  reserved_by_cost jsonb:='{}'::jsonb;
  cost_key text;
  protected_qty numeric;$reserve$);

  anchor:='  for lot in select b.id,b.remaining_qty,b.purchase_price';
  if strpos(definition,anchor)=0 then raise exception 'Stock damage FIFO loop missing'; end if;
  definition:=replace(definition,anchor,$reserve$
  if p_imei is null and jsonb_array_length(available_units)>0 then
    if exists(select from jsonb_array_elements(available_units) u
      where case when jsonb_typeof(u->'costPrice')='number' then (u->>'costPrice')::numeric<0 else true end) then
      raise exception 'Verify the original purchase costs of tracked devices first';
    end if;
    select jsonb_object_agg(trim_scale(cost)::text,qty) into reserved_by_cost
      from (select (u->>'costPrice')::numeric cost,count(*) qty from jsonb_array_elements(available_units) u group by 1) r;
    if exists(
      select from jsonb_each_text(reserved_by_cost) r
      where r.value::numeric>(select coalesce(sum(b.remaining_qty),0) from public.stock_batches b
        where b.store_id=p_store_id and b.product_id=product.id and b.purchase_price=r.key::numeric)
    ) then raise exception 'Stock lot quantity or original cost needs reconciliation'; end if;
  end if;

$reserve$||anchor);

  anchor:='    take:=least(lot.remaining_qty,left_to_remove);';
  if strpos(definition,anchor)=0 then raise exception 'Stock damage FIFO allocation missing'; end if;
  execute replace(definition,anchor,$reserve$    cost_key:=trim_scale(lot.purchase_price)::text;
    protected_qty:=least(lot.remaining_qty,coalesce((reserved_by_cost->>cost_key)::numeric,0));
    if protected_qty>0 then
      reserved_by_cost:=jsonb_set(reserved_by_cost,array[cost_key],to_jsonb((reserved_by_cost->>cost_key)::numeric-protected_qty));
    end if;
    take:=least(lot.remaining_qty-protected_qty,left_to_remove);
    if take=0 then continue; end if;$reserve$);
end $patch$;
