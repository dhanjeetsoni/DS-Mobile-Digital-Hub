-- Distinguish intentional quantity-only checkout from an older payload
-- missing its device identifiers. Old invoices retain a NULL marker.
set local lock_timeout = '3s';
alter table public.sale_items add column imei_omitted boolean;

create function ds_recovery.guard_sale_item_imei_omission()
returns trigger language plpgsql set search_path='' as $guard$
begin
  if current_user in ('anon','authenticated') then
    if tg_op = 'UPDATE' then
      if new.imei_omitted is distinct from old.imei_omitted then
        raise exception 'IMEI omission is recorded by checkout';
      end if;
    elsif new.imei_omitted is not null then
      raise exception 'IMEI omission is recorded by checkout';
    end if;
  end if;
  return new;
end
$guard$;
revoke all on function ds_recovery.guard_sale_item_imei_omission() from public,anon,authenticated;
create trigger guard_sale_item_imei_omission
before insert or update of imei_omitted on public.sale_items
for each row execute function ds_recovery.guard_sale_item_imei_omission();

do $migration$
declare
  original text;
  patched text;
begin
  original := pg_get_functiondef('public.atomic_complete_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb)'::regprocedure);
  patched := replace(original,
    'cost_price, warranty_enabled, warranty_months, warranty_start, warranty_end, is_gift)',
    'cost_price, warranty_enabled, warranty_months, warranty_start, warranty_end, is_gift, imei_omitted)');
  if patched = original then raise exception 'Checkout line columns not found'; end if;
  original := patched;
  patched := replace(original,
    'nullif(v_item->>''warranty_end'','''')::date, coalesce((v_item->>''is_gift'')::boolean,false)',
    'nullif(v_item->>''warranty_end'','''')::date, coalesce((v_item->>''is_gift'')::boolean,false), v_item->''imei_omitted'' = ''true''::jsonb');
  if patched = original then raise exception 'Checkout line values not found'; end if;
  execute patched;

  original := pg_get_functiondef('ds_recovery.reserve_sale_imeis(uuid,uuid,jsonb)'::regprocedure);
  patched := replace(original,
    '  if not (i ? ''selected_imeis'') then',
    $guard$  if i ? 'imei_omitted' then
   if i->'imei_omitted' is distinct from 'true'::jsonb
      or i->'selected_imeis' is distinct from '[]'::jsonb
      or coalesce((i->>'is_service')::boolean,false)
      or not exists (
       select 1 from public.products p
       where p.id=(i->>'product_id')::uuid and p.store_id=p_store
        and (p.is_mobile_phone or p.category in ('New Mobile','Second-Hand Mobile'))
      ) then
    raise exception 'IMEI reservation: invalid quantity-only phone line';
   end if;
   continue;
  end if;

  if not (i ? 'selected_imeis') then$guard$);
  if patched = original then raise exception 'IMEI reservation guard not found'; end if;
  execute patched;

  original := pg_get_functiondef('ds_recovery.release_returned_imei(uuid,uuid,jsonb)'::regprocedure);
  patched := replace(original,
    ' if v_qty<>1 or v_imei is null',
    $guard$ if v_imei is null and exists (
   select 1 from public.sale_items i join public.sales receipt on receipt.id=i.sale_id
   where i.sale_id=p_sale and receipt.store_id=p_store and i.product_id=v_product
   group by i.sale_id having bool_and(i.imei_omitted is true)
 ) and not exists (
   select 1 from ds_recovery.sale_imei_reservations
   where store_id=p_store and sale_id=p_sale and product_id=v_product
 ) then
  return null;
 end if;
 if v_qty<>1 or v_imei is null$guard$);
  if patched = original then raise exception 'IMEI return guard not found'; end if;
  execute patched;
end
$migration$;
