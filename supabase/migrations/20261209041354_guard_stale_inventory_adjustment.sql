set local lock_timeout='3s';
do $m$
declare definition text; anchor text:='  if p_delta is null or p_delta = 0 then';
begin
 select pg_get_functiondef('public.atomic_apply_stock_adjustment(uuid,uuid,numeric,text,text)'::regprocedure) into strict definition;
 if strpos(definition,'LOCAL_STOCK_REVIEW_REQUIRED')=0 then
  if strpos(definition,anchor)=0 then raise exception 'Unexpected stock adjustment definition'; end if;
  execute replace(definition,anchor,$guard$  if p_reason like 'Stock Health Check%' then
    raise exception 'invalid quantity: LOCAL_STOCK_REVIEW_REQUIRED; local batch mismatch cannot change cloud stock';
  end if;

$guard$||anchor);
 end if;
end $m$;
create or replace function public.atomic_apply_stock_adjustment_checked(
 p_store_id uuid,p_product_id uuid,p_expected_stock numeric,p_delta numeric,p_reason text,p_idempotency_key text
) returns uuid language plpgsql security definer set search_path='' as $f$
declare v_stock numeric; v_existing uuid;
begin
 if auth.uid() is null or not public.current_account_allowed() or not exists(
  select 1 from public.profiles p where p.id=auth.uid() and p.store_id=p_store_id and p.role in ('owner','manager','staff')
 ) then raise exception 'not authorized'; end if;
 if p_expected_stock is null or p_expected_stock<0 or p_expected_stock::text in ('NaN','Infinity','-Infinity')
 or p_delta is null or p_delta=0 or p_delta::text in ('NaN','Infinity','-Infinity')
 or p_idempotency_key is null or btrim(p_idempotency_key)='' then raise exception 'invalid quantity or idempotency key'; end if;
 select stock_qty into v_stock from public.products where store_id=p_store_id and id=p_product_id for update;
 if not found then raise exception 'invalid quantity: unknown product'; end if;
 select id into v_existing from public.stock_movements where store_id=p_store_id and product_id=p_product_id
 and movement_type='adjustment' and idempotency_key=p_idempotency_key and quantity=p_delta and created_by=auth.uid();
 if v_existing is not null then return v_existing; end if;
 if exists(select 1 from public.stock_movements where store_id=p_store_id and idempotency_key=p_idempotency_key) then
  raise exception 'invalid quantity: conflicting adjustment idempotency key';
 end if;
 if v_stock is distinct from p_expected_stock then raise exception 'STOCK_CHANGED: reload and verify physical count before adjustment'; end if;
 return public.atomic_apply_stock_adjustment(p_store_id,p_product_id,p_delta,p_reason,p_idempotency_key);
end $f$;
revoke all on function public.atomic_apply_stock_adjustment_checked(uuid,uuid,numeric,numeric,text,text) from public,anon;
grant execute on function public.atomic_apply_stock_adjustment_checked(uuid,uuid,numeric,numeric,text,text) to authenticated;
