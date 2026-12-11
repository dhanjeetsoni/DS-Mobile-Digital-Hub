set local lock_timeout='3s';

-- Staff checkout can resolve an existing item by ID or SKU. Catalog writes,
-- purchase inward and manual stock adjustments require a shop manager/owner.
do $migration$
declare
 routine regprocedure;
 definition text;
 old_guard constant text := $guard$v_role is null or v_role not in ('owner','manager','staff')$guard$;
 owner_guard constant text := $guard$v_role is null or v_role not in ('owner','manager')$guard$;
 insert_anchor constant text := '    insert into public.products(store_id, sku, barcode, brand, model, category, cost_price, selling_price, stock_qty, min_stock, client_id, pending_cost)';
 snapshot_start constant text := '  select coalesce(jsonb_agg(';
 snapshot_end constant text := '  select coalesce(jsonb_agg(' || chr(10) || '    (s-';
 photo_anchor constant text := $guard$   if jsonb_typeof(l->'sellingPrice') is distinct from 'number' then raise exception 'Selling price required'; end if;$guard$;
 block_start integer;
 block_stop integer;
begin
 foreach routine in array array[
  'public.upsert_product_catalog(uuid,text,text,text,text,text,text,text,numeric,numeric,numeric,numeric,boolean,numeric,boolean,integer,boolean,text,text,jsonb,numeric,numeric,boolean,boolean,numeric,jsonb,jsonb,jsonb,text)'::regprocedure,
  'public.atomic_complete_purchase(uuid,text,uuid,text,text,text,text,jsonb)'::regprocedure,
  'public.atomic_apply_stock_adjustment(uuid,uuid,numeric,text,text)'::regprocedure
 ] loop
  definition:=pg_get_functiondef(routine);
  if strpos(definition,old_guard)=0 then raise exception 'Unexpected authorization check in %',routine; end if;
  execute replace(definition,old_guard,owner_guard);
 end loop;

 routine:='public.atomic_apply_stock_adjustment_checked(uuid,uuid,numeric,numeric,text,text)'::regprocedure;
 definition:=pg_get_functiondef(routine);
 if strpos(definition,$guard$p.role in ('owner','manager','staff')$guard$)=0 then raise exception 'Unexpected authorization check in %',routine; end if;
 execute replace(definition,$guard$p.role in ('owner','manager','staff')$guard$,$guard$p.role in ('owner','manager')$guard$);

 routine:='public.resolve_product_for_sale(uuid,text,text,text,text,text,numeric,numeric,numeric,numeric)'::regprocedure;
 definition:=pg_get_functiondef(routine);
 if strpos(definition,insert_anchor)=0 then raise exception 'Unexpected product creation path in %',routine; end if;
 execute replace(definition,insert_anchor,$guard$    if v_role='staff' then
      raise exception 'not authorized: ask the owner to sync or add this product';
    end if;
$guard$||insert_anchor);

 routine:='public.save_store_state_for_user(jsonb,bigint)'::regprocedure;
 definition:=pg_get_functiondef(routine);
 block_start:=strpos(definition,snapshot_start);
 block_stop:=strpos(definition,snapshot_end);
 if block_start=0 or block_stop<=block_start or strpos(definition,'into v_products')=0 or strpos(definition,'into v_batches')=0 then
  raise exception 'Unexpected stock snapshot merge in %',routine;
 end if;
 execute substr(definition,1,block_start-1)||$snapshot$  -- The owner snapshot owns metadata and opening batches. Staff checkout
  -- updates quantities through relational sale RPCs. Reflect confirmed stock.
  select coalesce(jsonb_agg(case when stock.qty is null then product.value
    else jsonb_set(product.value,'{stock}',to_jsonb(stock.qty),true) end order by product.position),'[]'::jsonb)
  into v_products
  from jsonb_array_elements(coalesce(v_current->'products','[]'::jsonb)) with ordinality product(value,position)
  left join lateral (
    select p.stock_qty qty from public.products p where p.store_id=v_store
      and (p.client_id=product.value->>'id' or p.id::text=product.value->>'id' or p.sku=nullif(product.value->>'sku',''))
    order by (p.client_id=product.value->>'id' or p.id::text=product.value->>'id') desc nulls last, p.id limit 1
  ) stock on true;
  v_batches:=coalesce(v_current->'stockBatches','[]'::jsonb);

$snapshot$||substr(definition,block_stop);
 routine:='ds_purchase_review.post_draft(uuid,integer)'::regprocedure;
 definition:=pg_get_functiondef(routine);
 if strpos(definition,photo_anchor)=0 then raise exception 'Unexpected verification check in %',routine; end if;
 execute replace(definition,photo_anchor,$guard$   if l->'photoRequired'='true'::jsonb and v_photo='' then
    raise exception 'Add and verify a product photo before posting this item';
   end if;
$guard$||photo_anchor);
end $migration$;
