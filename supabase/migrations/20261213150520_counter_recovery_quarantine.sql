set local lock_timeout = '3s';

create function public.review_counter_stock_sale(p_store_id uuid, p_operation_id text, p_retry boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  queued public.sync_queue%rowtype;
  receipt jsonb;
  items jsonb;
begin
  if not public.current_account_allowed() or not exists (
    select 1 from public.profiles where id=auth.uid() and store_id=p_store_id and role in ('owner','manager')
  ) then raise exception 'Stock review access denied' using errcode='42501'; end if;
  select * into queued from public.sync_queue
  where store_id=p_store_id and operation_id=p_operation_id
    and coalesce(nullif(operation_type,''),operation)='sale'
    and status in ('failed','abandoned')
    and last_error ~* '^(SALE_STOCK_REVIEW: |insufficient (inventory|stock)|IMEI reservation: device (already reserved or sold|not available))'
  for update;
  if not found or exists(select 1 from public.sales where store_id=p_store_id and idempotency_key=p_operation_id) then
    raise exception 'This bill has no pending stock review';
  end if;

  receipt:=coalesce(queued.payload->'sale',queued.payload);
  select coalesce(jsonb_agg(jsonb_build_object('name',left(item->>'name',140),'quantity',item->>'qty')),'[]'::jsonb)
    into items from (select value as item from jsonb_array_elements(receipt->'items') limit 100) lines;
  if p_retry then
    update public.sync_queue set status='pending',retry_count=0,last_error=null where id=queued.id;
  end if;
  return jsonb_build_object('reference',receipt->>'invoiceNo','total',receipt->'total',
    'paid',receipt->'amountPaid','due',receipt->'dueAmount','items',items,'queued',coalesce(p_retry,false));
end
$$;
revoke all on function public.review_counter_stock_sale(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.review_counter_stock_sale(uuid,text,boolean) to authenticated;

create function public.list_bill_photo_archive(p_store_id uuid,p_after text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not public.current_account_allowed() or not exists (
    select 1 from public.profiles where id=auth.uid() and store_id=p_store_id and role='owner'
  ) then raise exception 'Bill photo archive access denied' using errcode='42501'; end if;
  with candidates as (
    select o.name, (o.metadata->>'size')::integer as size, coalesce(o.metadata->>'eTag','') as etag, s.invoice_no
    from storage.objects o
    join public.sales s on s.id::text=split_part(o.name,'/',2) and s.store_id=p_store_id
    where o.bucket_id='sale-bill-photos'
      and o.name like p_store_id::text || '/%'
      and ds_recovery.can_access_sale_bill_photo(o.name)
      and case when o.metadata->>'size' ~ '^[0-9]{1,6}$' then (o.metadata->>'size')::integer between 1 and 921600 else false end
      and (p_after is null or o.name>p_after)
    order by o.name limit 51
  ), selected as (select * from candidates order by name limit 50)
  select jsonb_build_object('objects',coalesce(jsonb_agg(jsonb_build_object(
    'name',replace(substr(name,38),'/','--'),'size',size,'etag',etag,'reference',invoice_no
  ) order by name),'[]'::jsonb),'nextCursor',case when (select count(*) from candidates)>50 then max(name) end,'skipped',0)
  into result from selected;
  return result;
end
$$;
revoke all on function public.list_bill_photo_archive(uuid,text) from public,anon,authenticated;
grant execute on function public.list_bill_photo_archive(uuid,text) to authenticated;

-- A missing condition in a legacy checkpoint is treated as sellable.
alter table public.returns add column stock_disposition text default 'sellable'
  check (stock_disposition in ('sellable','open_box','damaged'));

do $migration$
declare
  original text;
  patched text;
begin
  original:=pg_get_functiondef('ds_recovery.release_returned_imei(uuid,uuid,jsonb)'::regprocedure);
  patched:=replace(original,
    ' update ds_recovery.sale_imei_reservations set released_at=now()',
    $guard$
 if p_item->>'stock_disposition' in ('open_box','damaged') then
  perform 1 from ds_recovery.sale_imei_reservations where store_id=p_store and sale_id=p_sale
    and product_id=v_product and imei=v_imei and released_at is null for update;
  if not found then raise exception 'IMEI reservation: device not actively assigned to original invoice'; end if;
  return v_imei;
 end if;
 update ds_recovery.sale_imei_reservations set released_at=now()$guard$);
  if patched=original then raise exception 'Serialized return condition anchor missing'; end if;
  execute patched;

  original:=pg_get_functiondef('public.record_return(uuid,uuid,text,uuid,text,text,text,text,jsonb,text)'::regprocedure);
  patched:=replace(original,'v_returned_imei text;', 'v_returned_imei text; v_disposition text;');
  patched:=replace(patched,
    'v_returned_imei:=ds_recovery.release_returned_imei(p_store_id,p_sale_id,v_item);',
    $guard$v_disposition:=coalesce(v_item->>'stock_disposition','sellable');
    if v_disposition not in ('sellable','open_box','damaged') then raise exception 'invalid stock disposition'; end if;
    v_returned_imei:=ds_recovery.release_returned_imei(p_store_id,p_sale_id,v_item);
    if v_disposition='sellable' then$guard$);
  patched:=replace(patched,
    'insert into public.returns(store_id,sale_id,product_id,quantity,refund_amount,reason,return_no,customer_id,refund_method,notes,return_type,idempotency_key,created_by,approval_request_id,returned_imei)',
    'end if;
    insert into public.returns(store_id,sale_id,product_id,quantity,refund_amount,reason,return_no,customer_id,refund_method,notes,return_type,idempotency_key,created_by,approval_request_id,returned_imei,stock_disposition)');
  patched:=replace(patched,'auth.uid(),null,v_returned_imei);','auth.uid(),null,v_returned_imei,v_disposition);');
  if patched not like '%v_disposition text;%'
    or patched not like '%if v_disposition=''sellable'' then%'
    or patched not like '%returned_imei,stock_disposition)%'
    or patched not like '%v_returned_imei,v_disposition);%' then raise exception 'Return condition anchors missing'; end if;
  execute patched;

  original:=pg_get_functiondef('ds_accounting.reconcile_trade_adjustment(uuid,text,uuid,uuid)'::regprocedure);
  patched:=replace(original,'v_returncost:=round(r.quantity*v_cost,2);',
    'v_returncost:=case when coalesce(r.stock_disposition,''sellable'')=''sellable'' then round(r.quantity*v_cost,2) else 0 end;');
  if patched=original then raise exception 'Return accounting condition anchor missing'; end if;
  execute patched;
end $migration$;

alter table public.warranty_claims add column service_details jsonb;

create function public.warranty_claim_followup(
  p_store_id uuid,p_claim_no text,p_sale_id uuid,p_changes jsonb default null,p_expected text default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  claim public.warranty_claims%rowtype;
  sent date;
  replacement date;
  details jsonb;
  today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.current_account_allowed() or not exists(
    select 1 from public.profiles where id=auth.uid() and store_id=p_store_id and role in ('owner','manager')
  ) then raise exception 'Warranty access denied' using errcode='42501'; end if;
  select * into strict claim from public.warranty_claims
  where store_id=p_store_id and claim_no=p_claim_no and sale_id=p_sale_id
  for update;
  details:=claim.service_details;
  if p_changes is not null then
    if details->>'updatedAt' is distinct from p_expected then
      raise exception 'Follow-up changed on another device. Reopen the claim before saving.';
    end if;
    sent:=nullif(p_changes->>'supplierSent','')::date;
    replacement:=nullif(p_changes->>'replacementReceived','')::date;
    if sent>today or replacement>today or (sent is not null and replacement<sent) then
      raise exception 'Check supplier and replacement dates';
    end if;
    details:=jsonb_build_object('supplier',left(btrim(p_changes->>'supplier'),160),
      'supplierSent',sent,'replacementReceived',replacement,
      'replacementRef',left(btrim(p_changes->>'replacementRef'),120),
      'notes',left(btrim(p_changes->>'notes'),1200),
      'updatedAt',clock_timestamp(),'updatedBy',auth.uid());
    update public.warranty_claims set service_details=details where id=claim.id;
  end if;
  return jsonb_build_object('claimId',claim.id,'details',details);
exception when no_data_found or too_many_rows then
  raise exception 'Unique synchronized warranty claim not found for this original invoice';
end
$$;
revoke all on function public.warranty_claim_followup(uuid,text,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.warranty_claim_followup(uuid,text,uuid,jsonb,text) to authenticated;

-- Three segments continue to serve original receipts. Claim evidence uses a
-- fourth segment and is readable only by the active management account.
create or replace function ds_recovery.can_access_sale_bill_photo(p_name text)
returns boolean language sql stable security definer set search_path='' as $$
  select case when auth.uid() is not null and
    p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/)?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]jpg$'
    then public.current_account_allowed() and exists(
      select 1 from public.sales s
      join public.profiles p on p.store_id=s.store_id and p.id=auth.uid()
      where s.store_id=(split_part(p_name,'/',1))::uuid and s.id=(split_part(p_name,'/',2))::uuid
        and case when split_part(p_name,'/',4)<>'' then
          p.role in ('owner','manager') and exists(select 1 from public.warranty_claims c
            where c.id=split_part(p_name,'/',3)::uuid and c.store_id=s.store_id and c.sale_id=s.id)
        else p.role in ('owner','manager') or
          (p.role='staff' and s.created_by=p.id and (p.visibility_from is null or s.created_at>=p.visibility_from))
        end
    )
    else false end
$$;

create function public.read_month_end_source_review(p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  shop uuid:=ds_accounting.owner_store();
  from_ts timestamptz;
  until_ts timestamptz;
  groups jsonb;
  queue_count bigint;
begin
  if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Invalid review dates'; end if;
  from_ts:=p_from::timestamp at time zone 'Asia/Kolkata';
  until_ts:=(p_to+1)::timestamp at time zone 'Asia/Kolkata';
  with sources as (
    select 'pos'::text kind,id,created_at from public.sales where store_id=shop and status is distinct from 'Cancelled'
    union all select 'purchase',id,created_at from public.purchases where store_id=shop
    union all select 'supplier_payment',id,created_at from public.supplier_transactions where store_id=shop and type='payment'
    union all select 'customer_payment',id,created_at from public.customer_payments where store_id=shop
    union all select 'expense',id,created_at from public.expenses where store_id=shop
    union all select 'drawing',id,created_at from public.personal_drawings where store_id=shop
    union all select 'return',id,created_at from public.returns where store_id=shop
    union all select 'exchange',id,created_at from public.exchanges where store_id=shop
  ), compared as (
    select s.kind,count(*) source_count,count(*) filter(where e.event_kind='posting') posted
    from sources s
    left join lateral (
      select j.event_kind from ds_accounting.pos_events j
      where j.store_id=shop and j.source_kind=s.kind and j.source_id=s.id
      order by j.id desc limit 1
    ) e on true
    where s.created_at>=from_ts and s.created_at<until_ts
    group by s.kind
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'sources',source_count,'posted',posted) order by kind),'[]'::jsonb)
  into groups from compared;
  select count(*) into queue_count from public.sync_queue
  where store_id=shop and status in ('pending','syncing','failed','abandoned') and created_at<until_ts;
  return jsonb_build_object('from',p_from,'to',p_to,'groups',groups,'pending',queue_count);
end
$$;
revoke all on function public.read_month_end_source_review(date,date) from public,anon,authenticated;
grant execute on function public.read_month_end_source_review(date,date) to authenticated;

create function public.close_reviewed_journal_period(p_from date,p_to date,p_confirmation text,p_review jsonb,p_notes text)
returns date language plpgsql security definer set search_path='' as $$
declare
  shop uuid:=ds_accounting.owner_store();
  current_review jsonb;
  closing_day date;
  already_closed date;
begin
  if char_length(btrim(coalesce(p_notes,''))) not between 8 and 800 then raise exception 'Enter a review reference or explanation'; end if;
  select journal_closed_through into already_closed from public.stores where id=shop for update;
  if already_closed is not null and p_to<=already_closed then raise exception 'Journal already closed through this date';end if;
  if already_closed is not null and p_from<>already_closed+1 then raise exception 'Review must start on the first date after the last lock';end if;
  current_review:=public.read_month_end_source_review(p_from,p_to);
  if p_review is distinct from current_review then raise exception 'Source or queue totals changed. Reload the review before closing';end if;
  closing_day:=public.close_journal_period(p_to,p_confirmation);
  insert into public.audit_logs(store_id,user_id,action,details) values(
    shop,auth.uid(),'journal_period_reviewed',current_review||jsonb_build_object('notes',btrim(p_notes))
  );
  return closing_day;
end
$$;
revoke all on function public.close_reviewed_journal_period(date,date,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.close_reviewed_journal_period(date,date,text,jsonb,text) to authenticated;

create function ds_recovery.preserve_owner_credit_limits()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and store_id=new.store_id and role='staff') then
    return new;
  end if;
  if jsonb_typeof(new.state->'customers') is distinct from 'array' then
    if jsonb_typeof(old.state->'customers')='array' then
      new.state:=jsonb_set(new.state,'{customers}',old.state->'customers',true);
    end if;
    return new;
  end if;
  new.state:=jsonb_set(new.state,'{customers}',(
    with protected as (
      select entry as customer,entry->>'id' as id
      from jsonb_array_elements(case when jsonb_typeof(old.state->'customers')='array'
        then old.state->'customers' else '[]'::jsonb end) entry
      where entry ? 'creditLimit' and entry->>'id' is not null
    ), incoming as (
      select customer,position from jsonb_array_elements(new.state->'customers') with ordinality item(customer,position)
    ), merged as (
      select (incoming.customer-'creditLimit') ||
        case when protected.id is not null then jsonb_build_object('creditLimit',protected.customer->'creditLimit') else '{}'::jsonb end as customer,
        incoming.position
      from incoming left join protected on protected.id=incoming.customer->>'id'
      union all
      select protected.customer,null from protected
      where not exists(select 1 from incoming where incoming.customer->>'id'=protected.id)
    )
    select coalesce(jsonb_agg(customer order by position nulls last,customer->>'id'),'[]'::jsonb) from merged
  ),true);
  return new;
end;
$$;
revoke all on function ds_recovery.preserve_owner_credit_limits() from public,anon,authenticated;
create trigger preserve_owner_credit_limits before update on public.store_state
for each row execute function ds_recovery.preserve_owner_credit_limits();
