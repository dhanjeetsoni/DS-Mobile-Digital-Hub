-- Pending stock stays invisible to staff and cannot be sold through older clients.
CREATE OR REPLACE FUNCTION public.sync_products_staff_view()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    delete from public.products_staff_view where id = old.id;
    return old;
  end if;

  if new.review_status = 'pending_review' then
    delete from public.products_staff_view where id = new.id;
    return new;
  end if;
  insert into public.products_staff_view (
    id, store_id, client_id, sku, barcode, brand, model, category, mrp, selling_price,
    stock_qty, min_stock, photo, photos, specifications, feature_highlights,
    warranty_enabled, warranty_months,
    require_customer_details, supplier, notes, compatible_models,
    screen_size_inches, screen_size_max_inches, is_mobile_phone, is_spare_part,
    updated_at
  ) values (
    new.id, new.store_id, new.client_id, new.sku, new.barcode, new.brand, new.model, new.category, new.mrp, new.selling_price,
    new.stock_qty, new.min_stock, new.photo, new.photos, new.specifications, new.feature_highlights,
    new.warranty_enabled, new.warranty_months,
    new.require_customer_details, new.supplier, new.notes, new.compatible_models,
    new.screen_size_inches, new.screen_size_max_inches, new.is_mobile_phone, new.is_spare_part,
    now()
  )
  on conflict (id) do update set
    store_id = excluded.store_id, client_id = excluded.client_id, sku = excluded.sku,
    barcode = excluded.barcode, brand = excluded.brand, model = excluded.model, category = excluded.category,
    mrp = excluded.mrp, selling_price = excluded.selling_price, stock_qty = excluded.stock_qty, min_stock = excluded.min_stock,
    photo = excluded.photo, photos = excluded.photos,
    specifications = excluded.specifications, feature_highlights = excluded.feature_highlights,
    warranty_enabled = excluded.warranty_enabled, warranty_months = excluded.warranty_months,
    require_customer_details = excluded.require_customer_details, supplier = excluded.supplier,
    notes = excluded.notes, compatible_models = excluded.compatible_models,
    screen_size_inches = excluded.screen_size_inches, screen_size_max_inches = excluded.screen_size_max_inches,
    is_mobile_phone = excluded.is_mobile_phone, is_spare_part = excluded.is_spare_part,
    updated_at = now();
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.enforce_sale_item_product_store_match()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_sale_store_id uuid;
  v_product_store_id uuid;
  v_review_status text;
begin
  if new.product_id is null then
    return new;
  end if;

  select store_id into v_sale_store_id from public.sales where id = new.sale_id;
  select store_id,review_status into v_product_store_id,v_review_status from public.products where id = new.product_id;
  if v_review_status = 'pending_review' then raise exception 'Stock needs verification before sale'; end if;

  if v_sale_store_id is not null and v_product_store_id is not null
     and v_sale_store_id <> v_product_store_id then
    raise exception 'sale_items store mismatch: product % belongs to a different store than sale %', new.product_id, new.sale_id;
  end if;

  return new;
end;
$function$;
delete from public.products_staff_view v using public.products p where v.id=p.id and p.review_status='pending_review';
alter table ds_purchase_review.drafts drop constraint drafts_created_by_fkey, alter column created_by drop not null;
alter table ds_purchase_review.drafts add constraint drafts_created_by_fkey foreign key (created_by) references public.profiles(id) on delete set null;
alter table ds_purchase_review.drafts drop constraint drafts_purchase_id_fkey;
alter table ds_purchase_review.drafts add constraint drafts_purchase_id_fkey foreign key (purchase_id) references public.purchases(id) on delete set null;
create or replace function public.set_product_review_status(p_store_id uuid,p_product_id uuid,p_approve boolean) returns void
language plpgsql security definer set search_path='' as $$
declare v_product public.products%rowtype; v_remaining numeric;
begin
 if not public.current_account_allowed() or not exists(select 1 from public.profiles where id=auth.uid() and store_id=p_store_id and role in ('owner','manager')) then raise exception 'not authorized' using errcode='42501'; end if;
 select * into v_product from public.products where id=p_product_id and store_id=p_store_id and review_status='pending_review' for update;
 if not found then raise exception 'Pending product not found or already processed'; end if;
 if p_approve then
  if v_product.pending_cost is distinct from false or v_product.cost_price is null or v_product.cost_price<0 or v_product.selling_price is null or v_product.selling_price<=0 or v_product.selling_price<v_product.cost_price or v_product.stock_qty<=0 or trunc(v_product.stock_qty)<>v_product.stock_qty or v_product.cost_price::text in ('NaN','Infinity','-Infinity') or v_product.selling_price::text in ('NaN','Infinity','-Infinity') or v_product.stock_qty::text in ('NaN','Infinity','-Infinity') then raise exception 'Needs verification: enter valid purchase price, selling price and quantity'; end if;
  if coalesce(v_product.confidential_price,0)>0 and (v_product.confidential_price<v_product.cost_price or v_product.confidential_price>v_product.selling_price) then raise exception 'Needs verification: invalid confidential price'; end if;
  if coalesce(v_product.mrp,0)>0 and v_product.mrp<v_product.selling_price then raise exception 'Needs verification: MRP below selling price'; end if;
  if v_product.is_mobile_phone then raise exception 'Register IMEI through dedicated mobile workflow'; end if;
  if exists(select 1 from public.stock_batches where store_id=p_store_id and product_id=p_product_id and qty<>remaining_qty) then raise exception 'Pending stock has consumed FIFO lots; reconcile before approval'; end if;
  select coalesce(sum(remaining_qty),0) into v_remaining from public.stock_batches where store_id=p_store_id and product_id=p_product_id;
  if v_remaining<>v_product.stock_qty then raise exception 'Pending stock FIFO quantity mismatch; reconcile before approval'; end if;
  update public.stock_batches set purchase_price=v_product.cost_price where store_id=p_store_id and product_id=p_product_id and source='opening_catalog' and qty=remaining_qty;
  if exists(select 1 from public.stock_batches where store_id=p_store_id and product_id=p_product_id and remaining_qty>0 and purchase_price is null) then raise exception 'Pending stock has missing FIFO cost'; end if;
  update public.products set review_status='live',updated_at=now() where id=p_product_id and store_id=p_store_id;
 else
  delete from public.products where id=p_product_id and store_id=p_store_id and review_status='pending_review';
 end if;
end $$;
revoke execute on function public.set_product_review_status(uuid,uuid,boolean) from public,anon;
grant execute on function public.set_product_review_status(uuid,uuid,boolean) to authenticated;
