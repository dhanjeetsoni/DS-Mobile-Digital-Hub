-- Original paper bills are private and linked to a committed sale by UUID.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('sale-bill-photos','sale-bill-photos',false,921600,array['image/jpeg']);

create or replace function ds_recovery.can_access_sale_bill_photo(p_name text)
returns boolean language sql stable security definer set search_path='' as $$
  select case when auth.uid() is not null
    and p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]jpg$'
    then public.current_account_allowed() and exists(
      select 1 from public.sales s
      join public.profiles p on p.store_id=s.store_id and p.id=auth.uid()
      where s.store_id=(split_part(p_name,'/',1))::uuid
        and s.id=(split_part(p_name,'/',2))::uuid
        and (p.role in ('owner','manager') or
          (p.role='staff' and s.created_by=p.id and (p.visibility_from is null or s.created_at>=p.visibility_from)))
    )
    else false end
$$;
revoke all on function ds_recovery.can_access_sale_bill_photo(text) from public,anon;
grant execute on function ds_recovery.can_access_sale_bill_photo(text) to authenticated,anon;

create policy sale_bill_photo_read on storage.objects for select to authenticated
  using (bucket_id='sale-bill-photos' and (select ds_recovery.can_access_sale_bill_photo(name)));
create policy sale_bill_photo_insert on storage.objects for insert to authenticated
  with check (bucket_id='sale-bill-photos' and (select ds_recovery.can_access_sale_bill_photo(name)));

-- Keep these protections even if another module later adds a broad storage policy.
create policy sale_bill_photo_require_read on storage.objects as restrictive for select to anon,authenticated
  using (case when bucket_id='sale-bill-photos' then (select ds_recovery.can_access_sale_bill_photo(name)) else true end);
create policy sale_bill_photo_require_insert on storage.objects as restrictive for insert to anon,authenticated
  with check (case when bucket_id='sale-bill-photos' then (select ds_recovery.can_access_sale_bill_photo(name)) else true end);
create policy sale_bill_photo_immutable on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id<>'sale-bill-photos') with check (bucket_id<>'sale-bill-photos');
create policy sale_bill_photo_no_delete on storage.objects as restrictive for delete to anon,authenticated
  using (bucket_id<>'sale-bill-photos');

do $migration$
declare
  original text:=pg_get_functiondef('public.project_staff_state(jsonb)'::regprocedure);
  updated text;
begin
  updated:=replace(original,'return ds_recovery.strip_private_costs(v_state);',
    'return ds_recovery.strip_private_costs(v_state #- ''{settings,glassStockTemplates}'');');
  if original=updated then raise exception 'Staff projection anchor missing'; end if;
  execute updated;
end $migration$;
