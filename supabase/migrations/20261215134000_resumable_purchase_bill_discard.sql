-- Record the discard before deleting the original through the Storage API.
alter table ds_purchase_review.drafts
  add column discard_pending boolean not null default false,
  add constraint purchase_draft_discard_unposted check (not discard_pending or status = 'needs_verification');

create or replace function ds_purchase_review.read_draft(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); d ds_purchase_review.drafts%rowtype;
begin
 select * into d from ds_purchase_review.drafts where id=p_id and store_id=sid;
 if not found then raise exception 'Draft not found'; end if;
 return jsonb_build_object('id',d.id,'hash',d.source_hash,'revision',d.revision,'status',d.status,
   'payload',d.payload,'purchaseId',d.purchase_id,'discardPending',d.discard_pending);
end $$;

create or replace function ds_purchase_review.list_drafts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); result jsonb;
begin
 select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'revision',d.revision,'status',d.status,
   'supplier',d.payload->>'supplier','invoiceRef',d.payload->>'invoiceRef','invoiceDate',d.payload->>'invoiceDate',
   'total',d.payload->'billTotal','lineCount',jsonb_array_length(d.payload->'lines'),'updatedAt',d.updated_at,
   'purchaseId',d.purchase_id,'discardPending',d.discard_pending) order by d.updated_at desc),'[]'::jsonb)
 into result
 from (select * from ds_purchase_review.drafts where store_id=sid
       order by (status='needs_verification') desc,updated_at desc limit 100) d;
 return result;
end $$;

create function ds_purchase_review.request_discard(p_id uuid,p_revision integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); d ds_purchase_review.drafts%rowtype;
begin
 select * into d from ds_purchase_review.drafts
 where id=p_id and store_id=sid and status='needs_verification' for update;
 if not found or d.revision is distinct from p_revision then raise exception 'Draft changed or already posted'; end if;
 if not d.discard_pending then
   update ds_purchase_review.drafts set discard_pending=true,updated_at=now() where id=d.id;
 end if;
 return ds_purchase_review.read_draft(d.id);
end $$;

create function ds_purchase_review.prevent_pending_discard_update() returns trigger
language plpgsql set search_path='' as $$
begin
 if old.discard_pending then raise exception 'Deletion pending. Finish deleting this draft first.'; end if;
 return new;
end $$;

create trigger purchase_bill_pending_discard_lock before update on ds_purchase_review.drafts
for each row execute function ds_purchase_review.prevent_pending_discard_update();

create or replace function ds_purchase_review.archive_access(p_name text,p_operation text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(public.current_account_allowed(),false) and exists(
 select 1 from public.profiles p join ds_purchase_review.drafts d on d.store_id=p.store_id
 where p.id=auth.uid() and p.role in ('owner','manager')
 and p_name=d.store_id::text||'/'||d.id::text||'/'||d.source_hash
 and (p_operation='read' or (p_operation='insert' and not d.discard_pending)
      or (p_operation='delete' and d.discard_pending))
 )
$$;

create or replace function ds_purchase_review.discard_draft(p_id uuid,p_revision integer) returns boolean
language plpgsql security definer set search_path='' as $$
declare sid uuid:=ds_purchase_review.owner_store(); d ds_purchase_review.drafts%rowtype;
begin
 select * into d from ds_purchase_review.drafts where id=p_id and store_id=sid for update;
 if not found then return true; end if;
 if not d.discard_pending or d.revision is distinct from p_revision then
   raise exception 'Draft changed. Start deletion from the current saved draft.';
 end if;
 if exists(select 1 from storage.objects o where o.bucket_id='purchase-bill-originals'
     and o.name=d.store_id::text||'/'||d.id::text||'/'||d.source_hash) then
   raise exception 'The original attachment is still present. Finish deletion when online.';
 end if;
 delete from ds_purchase_review.drafts where id=d.id;
 return true;
end $$;

create function public.request_purchase_bill_discard(p_id uuid,p_revision integer) returns jsonb
language sql security invoker set search_path='' as $$select ds_purchase_review.request_discard(p_id,p_revision)$$;
revoke all on function ds_purchase_review.prevent_pending_discard_update(),
  ds_purchase_review.request_discard(uuid,integer),public.request_purchase_bill_discard(uuid,integer) from public,anon,authenticated;
grant execute on function ds_purchase_review.request_discard(uuid,integer),public.request_purchase_bill_discard(uuid,integer) to authenticated;
