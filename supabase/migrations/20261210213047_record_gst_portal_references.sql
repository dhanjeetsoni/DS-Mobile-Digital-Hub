set local lock_timeout='3s';
create table ds_recovery.gst_portal_references (
 store_id uuid not null references public.stores(id) on delete cascade,
 sale_id uuid not null references public.sales(id),
 kind text not null check (kind in ('e_invoice','e_way_bill')),
 reference text not null,
 portal_document_date date not null,
 acknowledgement text,
 recorded_by uuid not null references auth.users(id),
 recorded_at timestamptz not null default now(),
 voided_by uuid references auth.users(id),
 voided_at timestamptz,
 void_reason text check (void_reason is null or char_length(void_reason) between 4 and 500),
 primary key (store_id,kind,reference)
);
create unique index gst_portal_reference_current on ds_recovery.gst_portal_references(store_id,sale_id,kind) where voided_at is null;
alter table ds_recovery.gst_portal_references enable row level security;
revoke all on ds_recovery.gst_portal_references from public,anon,authenticated;

create function public.gst_portal_reference_register(
 p_invoice text, p_kind text default null, p_reference text default null,
 p_date date default null, p_acknowledgement text default null, p_void_reason text default null
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 shop uuid:=public.my_store_id();
 sale public.sales%rowtype;
 entry ds_recovery.gst_portal_references%rowtype;
 reference_no text:=lower(btrim(p_reference));
 ack text:=nullif(btrim(p_acknowledgement),'');
begin
 if auth.uid() is null or shop is null or public.can_manage_store_profiles(shop) is not true then raise exception 'Owner or manager access required';end if;
 if p_kind is null then
  select * into sale from public.sales where store_id=shop and invoice_no=btrim(p_invoice);
 else
  select * into sale from public.sales where store_id=shop and invoice_no=btrim(p_invoice) for no key update;
 end if;
 if not found then raise exception 'Confirmed invoice not found for this shop';end if;
 if p_kind is not null then
  if p_kind not in ('e_invoice','e_way_bill') or reference_no is null then raise exception 'Invalid portal document type or reference';end if;
  select * into entry from ds_recovery.gst_portal_references r where r.store_id=shop and r.kind=p_kind and r.reference=reference_no;
  if p_void_reason is not null then
   if entry.sale_id is distinct from sale.id or entry.voided_at is not null or char_length(btrim(p_void_reason)) not between 4 and 500 then
    raise exception 'Select an active reference and provide a reason';
   end if;
   update ds_recovery.gst_portal_references set voided_at=now(),voided_by=auth.uid(),void_reason=btrim(p_void_reason)
    where store_id=shop and kind=p_kind and reference=reference_no;
  else
   if sale.status='Cancelled' then raise exception 'Invoice is cancelled';end if;
   if p_date is null or p_date<(sale.created_at at time zone 'Asia/Kolkata')::date or p_date>(now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Check the date shown on the official document';
   end if;
   if (p_kind='e_invoice' and (reference_no !~ '^[0-9a-f]{64}$' or ack is null or ack !~ '^[0-9]{1,24}$'))
      or (p_kind='e_way_bill' and (reference_no !~ '^[0-9]{12}$' or ack is not null)) then
    raise exception 'Check the official reference number and acknowledgement';
   end if;
   if entry.reference is not null then
    if entry.sale_id is distinct from sale.id or entry.voided_at is not null or entry.portal_document_date is distinct from p_date or entry.acknowledgement is distinct from ack then
     raise exception 'This portal reference already has a different record';
    end if;
   else
    if exists(select 1 from ds_recovery.gst_portal_references r where r.store_id=shop and r.sale_id=sale.id and r.kind=p_kind and r.voided_at is null) then
     raise exception 'A current reference already exists. Review it before recording another.';
    end if;
    insert into ds_recovery.gst_portal_references(store_id,sale_id,kind,reference,portal_document_date,acknowledgement,recorded_by)
    values(shop,sale.id,p_kind,reference_no,p_date,ack,auth.uid());
   end if;
  end if;
 end if;
 return jsonb_build_object('invoice',sale.invoice_no,'date',(sale.created_at at time zone 'Asia/Kolkata')::date,
  'total',sale.total,'status',sale.status,'references',coalesce((
    select jsonb_agg(jsonb_build_object('kind',r.kind,'reference',r.reference,'date',r.portal_document_date,
      'acknowledgement',r.acknowledgement,'recordedAt',r.recorded_at,'voidedAt',r.voided_at,'voidReason',r.void_reason)
      order by r.recorded_at desc,r.kind,r.reference)
    from ds_recovery.gst_portal_references r where r.store_id=shop and r.sale_id=sale.id),'[]'));
end $$;
revoke all on function public.gst_portal_reference_register(text,text,text,date,text,text) from public,anon;
grant execute on function public.gst_portal_reference_register(text,text,text,date,text,text) to authenticated;
