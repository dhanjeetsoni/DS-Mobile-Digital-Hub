-- Supplier originals are not public catalog photos. Every path is tied to an owner-visible draft.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('purchase-bill-originals','purchase-bill-originals',false,4194304,array['image/jpeg','image/png','image/webp']);
create function ds_purchase_review.archive_access(p_name text,p_operation text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.current_account_allowed(),false) and exists(
 select 1 from public.profiles p join ds_purchase_review.drafts d on d.store_id=p.store_id
 where p.id=auth.uid() and p.role in ('owner','manager')
 and p_name=d.store_id::text||'/'||d.id::text||'/'||d.source_hash
 and (p_operation in ('read','insert') or (p_operation='delete' and d.status='needs_verification'))
 )
$$;
revoke all on function ds_purchase_review.archive_access(text,text) from public,anon,authenticated;
grant execute on function ds_purchase_review.archive_access(text,text) to authenticated;
-- Restrictive guards prevent existing permissive policies from exposing this new bucket.
create policy jam_bill_archive_read_guard on storage.objects as restrictive for select to authenticated
using(bucket_id is distinct from 'purchase-bill-originals' or ds_purchase_review.archive_access(name,'read'));
create policy jam_bill_archive_insert_guard on storage.objects as restrictive for insert to authenticated
with check(bucket_id is distinct from 'purchase-bill-originals' or ds_purchase_review.archive_access(name,'insert'));
create policy jam_bill_archive_update_guard on storage.objects as restrictive for update to authenticated
using(bucket_id is distinct from 'purchase-bill-originals') with check(bucket_id is distinct from 'purchase-bill-originals');
create policy jam_bill_archive_delete_guard on storage.objects as restrictive for delete to authenticated
using(bucket_id is distinct from 'purchase-bill-originals' or ds_purchase_review.archive_access(name,'delete'));
create policy jam_bill_archive_anon_guard on storage.objects as restrictive for all to anon
using(bucket_id is distinct from 'purchase-bill-originals') with check(bucket_id is distinct from 'purchase-bill-originals');
create policy jam_bill_archive_read on storage.objects for select to authenticated
using(bucket_id='purchase-bill-originals' and ds_purchase_review.archive_access(name,'read'));
create policy jam_bill_archive_insert on storage.objects for insert to authenticated
with check(bucket_id='purchase-bill-originals' and ds_purchase_review.archive_access(name,'insert'));
create policy jam_bill_archive_delete on storage.objects for delete to authenticated
using(bucket_id='purchase-bill-originals' and ds_purchase_review.archive_access(name,'delete'));
create or replace function ds_purchase_review.discard_draft(p_id uuid,p_revision integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); d ds_purchase_review.drafts%rowtype;
begin
 select * into d from ds_purchase_review.drafts where id=p_id and store_id=sid and status='needs_verification' and revision=p_revision for update;
 if not found then raise exception 'Draft changed or already posted'; end if;
 if exists(select 1 from storage.objects o where o.bucket_id='purchase-bill-originals' and o.name=d.store_id::text||'/'||d.id::text||'/'||d.source_hash) then raise exception 'Remove original bill attachment before discarding this draft'; end if;
 delete from ds_purchase_review.drafts where id=d.id;
 return true;
end $$;
