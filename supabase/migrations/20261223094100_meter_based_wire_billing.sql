-- Preserve the billing unit in the catalogue and on each posted sale line.
-- Existing records have a null unit and retain their original amount and stock.
alter table public.products add column stock_unit text
  check (stock_unit is null or (stock_unit='meter'
    and stock_qty=round(stock_qty,2) and min_stock is not distinct from round(min_stock,2)
    and not coalesce(is_mobile_phone,false)));
alter table public.sale_items add column stock_unit text
  check (stock_unit is null or (stock_unit='meter' and quantity=round(quantity,2)));

-- Keep the older catalogue RPC signature for existing installers. The meter
-- entry point shares its account checks and opening FIFO insertion path.
do $wire_catalog$
declare original text; meter text;
begin
  select pg_get_functiondef(
    'public.upsert_product_catalog(uuid,text,text,text,text,text,text,text,numeric,numeric,numeric,numeric,boolean,numeric,boolean,integer,boolean,text,text,jsonb,numeric,numeric,boolean,boolean,numeric,jsonb,jsonb,jsonb,text)'::regprocedure
  ) into original;
  if strpos(original,'if v_id is not null then')=0 or
     strpos(original,'client_id, review_status')=0 or
     strpos(original,'    v_review_status')=0 or
     strpos(original,'brand = excluded.brand, model = excluded.model, category = excluded.category')=0
  then raise exception 'Unexpected catalogue function source'; end if;
  meter:=replace(original,'FUNCTION public.upsert_product_catalog(', 'FUNCTION public.upsert_meter_product_catalog(');
  meter:=replace(meter,$sql$SET search_path TO 'public'$sql$,$sql$SET search_path TO ''$sql$);
  meter:=replace(meter,'if v_id is not null then', $sql$if v_id is not null then
    if not exists(select from public.products where id=v_id and store_id=p_store_id and stock_unit='meter')
    then raise exception 'Stock unit differs. Create a separate catalogue product for meters.'; end if;$sql$);
  meter:=replace(meter,'client_id, review_status', 'client_id, review_status, stock_unit');
  meter:=replace(meter,'    v_review_status'||chr(10),'    v_review_status, ''meter'''||chr(10));
  meter:=replace(meter,'brand = excluded.brand, model = excluded.model, category = excluded.category',
    'brand = excluded.brand, model = excluded.model, category = excluded.category where products.stock_unit=''meter''');
  meter:=replace(meter,'returning id into v_id;', $sql$returning id into v_id;
  if v_id is null then raise exception 'Stock unit differs. Create a separate catalogue product for meters.'; end if;$sql$);
  execute meter;
end $wire_catalog$;
revoke all on function public.upsert_meter_product_catalog(uuid,text,text,text,text,text,text,text,numeric,numeric,numeric,numeric,boolean,numeric,boolean,integer,boolean,text,text,jsonb,numeric,numeric,boolean,boolean,numeric,jsonb,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.upsert_meter_product_catalog(uuid,text,text,text,text,text,text,text,numeric,numeric,numeric,numeric,boolean,numeric,boolean,integer,boolean,text,text,jsonb,numeric,numeric,boolean,boolean,numeric,jsonb,jsonb,jsonb,text) to authenticated;

-- Patch the checked active routines in place so existing wrappers, grants and
-- atomic FIFO/idempotency/authorization behavior remain in use.
do $wire_ledger$
declare original text; patched text;
begin
  select pg_get_functiondef('public.atomic_complete_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb)'::regprocedure) into original;
  if strpos(original,'v_subtotal + (v_qty * v_unit_price)')=0 or
     strpos(original,'v_floor_total:=v_floor_total+v_floor*v_qty;')=0 or
     strpos(original,'is_gift, imei_omitted)')=0 or
     strpos(original,'v_item->''imei_omitted'' = ''true''::jsonb')=0
  then raise exception 'Unexpected sale function source'; end if;
  patched:=replace(original,'if v_product.stock_qty < v_qty then',$sql$
    if (v_item ? 'stock_unit' and v_item->>'stock_unit' is distinct from v_product.stock_unit)
       or (v_product.stock_unit='meter' and (v_qty<>round(v_qty,2) or v_unit_price<>round(v_unit_price,2))) then
      raise exception 'invalid quantity: verify the stock unit, length and rate per meter';
    end if;
    if v_product.stock_qty < v_qty then$sql$);
  if patched=original then raise exception 'Missing sale stock validation'; end if;
  patched:=replace(patched,'v_subtotal + (v_qty * v_unit_price)',
    'v_subtotal + case when v_product.stock_unit=''meter'' then round(v_qty*v_unit_price,2) else v_qty*v_unit_price end');
  patched:=replace(patched,'v_floor_total:=v_floor_total+v_floor*v_qty;',
    'v_floor_total:=v_floor_total+case when v_product.stock_unit=''meter'' then round(v_floor*v_qty,2) else v_floor*v_qty end;');
  patched:=replace(patched,'is_gift, imei_omitted)', 'is_gift, imei_omitted, stock_unit)');
  patched:=replace(patched,'v_item->''imei_omitted'' = ''true''::jsonb',
    $sql$v_item->'imei_omitted' = 'true'::jsonb, (select p.stock_unit from public.products p where p.store_id=p_store_id and p.id=(v_item->>'product_id')::uuid)$sql$);
  execute patched;

  select pg_get_functiondef('public.atomic_complete_sale_v2(uuid,text,text,text,text,numeric,numeric,text,jsonb,numeric,numeric,numeric,numeric)'::regprocedure) into original;
  patched:=replace(original,$sql$sum((i->>'quantity')::numeric*(i->>'unit_price')::numeric)$sql$,
    $sql$sum(case when p.stock_unit='meter' then round((i->>'quantity')::numeric*(i->>'unit_price')::numeric,2)
      else (i->>'quantity')::numeric*(i->>'unit_price')::numeric end)$sql$);
  if patched=original or strpos(patched,'INTO v_total FROM jsonb_array_elements(p_items) i;')=0
  then raise exception 'Unexpected paid sale function source'; end if;
  patched:=replace(patched,'INTO v_total FROM jsonb_array_elements(p_items) i;',
    $sql$INTO v_total FROM jsonb_array_elements(p_items) i
      left join public.products p on p.store_id=p_store_id and p.id=(i->>'product_id')::uuid;$sql$);
  execute patched;

  select pg_get_functiondef('public.atomic_complete_purchase(uuid,text,uuid,text,text,text,text,jsonb)'::regprocedure) into original;
  patched:=replace(original,'v_total := v_total + (v_qty * v_price);',$sql$
    if (v_item ? 'stock_unit' and v_item->>'stock_unit' is distinct from v_product.stock_unit)
       or (v_product.stock_unit='meter' and (v_qty<>round(v_qty,2) or v_price<>round(v_price,2))) then
      raise exception 'invalid quantity: verify the stock unit, length and rate per meter';
    end if;
    v_total := v_total + case when v_product.stock_unit='meter' then round(v_qty*v_price,2) else v_qty*v_price end;
  $sql$);
  if patched=original then raise exception 'Unexpected purchase function source'; end if;
  execute patched;

  select pg_get_functiondef('public.set_product_review_status(uuid,uuid,boolean)'::regprocedure) into original;
  patched:=replace(original,'trunc(v_product.stock_qty)<>v_product.stock_qty',
    '(case when v_product.stock_unit=''meter'' then round(v_product.stock_qty,2) else trunc(v_product.stock_qty) end)<>v_product.stock_qty');
  if patched=original then raise exception 'Unexpected product review function source'; end if;
  execute patched;
end $wire_ledger$;

-- These callers already hold the original invoice lock. Cumulative paise
-- rounding makes multiple partial refunds add up to the original line total.
create function ds_recovery.meter_refund_amount(p_store uuid,p_sale uuid,p_product uuid,p_quantity numeric)
returns numeric language plpgsql stable set search_path='' as $wire$
declare price numeric; returned numeric; lines bigint;
begin
  select count(*),max(si.unit_price) into lines,price from public.sale_items si
    join public.sales s on s.id=si.sale_id and s.store_id=p_store
    where si.sale_id=p_sale and si.product_id=p_product and si.stock_unit='meter';
  if lines=0 then return null; end if;
  if lines<>1 or not exists(
    select from public.sales s where s.id=p_sale and s.store_id=p_store and s.status='Paid'
      and s.total=s.amount_paid and s.due_amount=0 and s.tax=0 and s.discount=0
      and coalesce(s.payment_method,'') not like 'Finance (%'
  ) then raise exception 'Review the original meter invoice before refunding'; end if;
  if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,2) then
    raise exception 'invalid quantity: enter meters to two decimal places';
  end if;
  select coalesce(sum(r.quantity),0) into returned from public.returns r
    where r.store_id=p_store and r.sale_id=p_sale and r.product_id=p_product;
  select returned+coalesce(sum(ei.quantity),0) into returned
    from public.exchange_items ei join public.exchanges e on e.id=ei.exchange_id
    where e.store_id=p_store and e.sale_id=p_sale and ei.product_id=p_product and ei.kind='returned';
  return round((returned+p_quantity)*price,2)-round(returned*price,2);
end $wire$;
revoke all on function ds_recovery.meter_refund_amount(uuid,uuid,uuid,numeric) from public,anon,authenticated;

do $wire_refunds$
declare original text; patched text;
begin
  select pg_get_functiondef('public.record_return(uuid,uuid,text,uuid,text,text,text,text,jsonb,text)'::regprocedure) into original;
  patched:=replace(original,$sql$v_refund := coalesce((v_item->>'refund_amount')::numeric,0);$sql$,$sql$
    v_refund := coalesce((v_item->>'refund_amount')::numeric,0);
    if v_refund is distinct from coalesce(ds_recovery.meter_refund_amount(
        p_store_id,p_sale_id,(v_item->>'product_id')::uuid,v_qty
      ),v_refund) then raise exception 'refund amount changed: refresh the original meter invoice'; end if;
  $sql$);
  if patched=original then raise exception 'Unexpected return function source'; end if;
  execute patched;

  select pg_get_functiondef('public.record_exchange(uuid,uuid,text,uuid,jsonb,jsonb,numeric,numeric,numeric,text,text,text)'::regprocedure) into original;
  patched:=replace(original,
    $sql$round(sum((j->>'quantity')::numeric*(j->>'unit_price')::numeric),2) FROM jsonb_array_elements(p_returned_items) j$sql$,
    $sql$sum(coalesce(ds_recovery.meter_refund_amount(p_store_id,p_sale_id,(j->>'product_id')::uuid,(j->>'quantity')::numeric),
         round((j->>'quantity')::numeric*(j->>'unit_price')::numeric,2))) FROM jsonb_array_elements(p_returned_items) j$sql$);
  if patched=original then raise exception 'Unexpected exchange function source'; end if;
  original:=patched;
  patched:=replace(original,
    $sql$round(sum((j->>'quantity')::numeric*(j->>'unit_price')::numeric),2) FROM jsonb_array_elements(p_replacement_items) j$sql$,
    $sql$sum(round((j->>'quantity')::numeric*(j->>'unit_price')::numeric,2)) FROM jsonb_array_elements(p_replacement_items) j$sql$);
  if patched=original then raise exception 'Unexpected exchange replacement function source'; end if;
  execute patched;
end $wire_refunds$;

do $wire_receipts$
declare original text; patched text;
begin
  select pg_get_functiondef('public.ensure_sale_telegram_bill()'::regprocedure) into original;
  patched:=replace(original,$sql$'quantity',i.quantity,'unitPrice',i.unit_price,'gift'$sql$,
    $sql$'quantity',i.quantity,'unitPrice',i.unit_price,'stockUnit',i.stock_unit,'gift'$sql$);
  if patched=original then raise exception 'Unexpected original receipt function source'; end if;
  execute patched;

  -- The scanned-bill workflow splits whole packs into whole stock units.
  -- Require measured inward for a wire so one billed reel cannot become 1 m.
  select pg_get_functiondef('ds_purchase_review.post_draft(uuid,integer)'::regprocedure) into original;
  patched:=replace(original,'   v_id:=v_product.id;',
    $sql$   if v_product.stock_unit='meter' then
     raise exception 'Use Stock Inward to enter the verified meter length and purchase rate for this wire.';
   end if;
   v_id:=v_product.id;$sql$);
  if patched=original then raise exception 'Unexpected verified purchase bill function source'; end if;
  execute patched;
end $wire_receipts$;
