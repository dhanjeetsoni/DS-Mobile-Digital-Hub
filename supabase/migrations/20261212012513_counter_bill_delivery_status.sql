set local lock_timeout = '3s';

-- The actor is the authenticated writer, not the name printed on a receipt.
-- Historical service outbox rows have no trusted actor and remain shop-only.
alter table public.telegram_outbox add column counter_actor_id uuid;

create function ds_recovery.tag_counter_bill_actor()
returns trigger
language plpgsql
security definer set search_path = '' as $$
begin
  select p.id into new.counter_actor_id
  from public.profiles p
  where p.id = auth.uid() and p.store_id = new.store_id;
  return new;
end
$$;

revoke all on function ds_recovery.tag_counter_bill_actor() from public, anon, authenticated;
create trigger tag_counter_bill_actor before insert on public.telegram_outbox
for each row when (new.bill_source_key is not null or new.sale_id is not null)
execute function ds_recovery.tag_counter_bill_actor();

create function public.read_counter_bill_status(p_store_id uuid, p_reference text default null)
returns jsonb
language plpgsql stable
security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  visibility_start timestamptz;
  shop_view boolean;
  bot_connected boolean;
  since_at timestamptz := now() - interval '30 days';
  search_ref text := lower(btrim(left(coalesce(p_reference,''),180)));
  result jsonb;
begin
  select role, visibility_from into actor_role, visibility_start
  from public.profiles where id = actor and store_id = p_store_id;
  if actor_role is null or actor_role not in ('owner','manager','staff') or not public.current_account_allowed() then
    raise exception 'Counter bill access denied' using errcode = '42501';
  end if;
  shop_view := actor_role in ('owner','manager');
  bot_connected := public.owner_bill_chat(p_store_id) is not null;

  with relational as (
    select 'pos:' || s.id::text as key, 'pos' as module, s.invoice_no as reference,
      s.created_at, s.idempotency_key as operation_id, s.created_by as writer
    from public.sales s where s.store_id = p_store_id
    union all
    select 'exchange:' || x.id::text, 'exchange', x.exchange_no, x.created_at, x.idempotency_key, x.created_by
    from public.exchanges x where x.store_id = p_store_id
    union all
    select 'return:' || r.receipt_key, 'return', r.return_no, r.created_at, r.idempotency_key, r.created_by
    from (
      select distinct on (receipt_key) coalesce(nullif(x.idempotency_key,''),x.id::text) as receipt_key,
        x.return_no,x.created_at,x.idempotency_key,x.created_by
      from public.returns x where x.store_id = p_store_id order by receipt_key,x.created_at desc,x.id
    ) r
  ), visible_relational as (
    select r.* from relational r
    where shop_view or (r.writer = actor and (visibility_start is null or r.created_at >= visibility_start))
  ), recent_snapshots as (
    select event.module || ':' || (entry->>'id') as key, event.module, left(event.reference,180) as reference,
      event.recorded as recorded_at
    from public.store_state s
    cross join lateral (values ('xeroxEntries'),('extraIncome'),('simActivations'),('jobs')) collections(collection)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.state->collection)='array' then s.state->collection else '[]'::jsonb end) entry
    cross join lateral (
      select 'xerox' as module, 'CYBER-' || (entry->>'id') as reference, entry->>'date' as recorded
        where collection='xeroxEntries' and case when jsonb_typeof(entry->'totalAmount')='number' then (entry->>'totalAmount')::numeric>0 else false end
      union all select 'income','INCOME-' || (entry->>'id'),entry->>'date'
        where collection='extraIncome' and case when jsonb_typeof(entry->'amount')='number' then (entry->>'amount')::numeric between 0 and 1000000000 else false end
      union all select 'sim',coalesce(nullif(entry->>'actNo',''),'SIM-' || (entry->>'id')),entry->>'date'
        where collection='simActivations' and jsonb_typeof(coalesce(entry#>'{collection,amount}',entry->'frcAmount'))='number'
      union all select 'repair-advance',coalesce(nullif(entry->>'jobNo',''),'REPAIR-' || (entry->>'id')) || '-ADV',entry->>'receivedDate'
        where collection='jobs' and case when jsonb_typeof(entry->'advance')='number' then (entry->>'advance')::numeric>0 else false end
      union all select 'repair-delivery',coalesce(nullif(entry->>'jobNo',''),'REPAIR-' || (entry->>'id')) || '-DEL',coalesce(entry->>'deliveredDate',entry->>'receivedDate')
        where collection='jobs' and entry->>'status'='Delivered' and jsonb_typeof(entry->'finalCharge')='number'
    ) event
    where shop_view and s.store_id = p_store_id and length(entry->>'id') between 1 and 150
      and (search_ref<>'' or event.recorded >= to_char(since_at at time zone 'Asia/Kolkata','YYYY-MM-DD'))
  ), queue_rows as (
    select q.operation_id, q.status, q.created_at, q.queued_by,
      coalesce(nullif(q.operation_type,''),q.operation) as operation,
      case coalesce(nullif(q.operation_type,''),q.operation)
        when 'sale' then coalesce(q.payload#>>'{sale,invoiceNo}',q.payload->>'invoiceNo')
        when 'return' then coalesce(q.payload#>>'{returnRecord,returnNo}',q.payload->>'returnNo')
        when 'exchange' then coalesce(q.payload#>>'{exchangeRecord,exchangeNo}',q.payload->>'exchangeNo')
      end as reference
    from public.sync_queue q
    where q.store_id = p_store_id and coalesce(nullif(q.operation_type,''),q.operation) in ('sale','return','exchange')
      and (shop_view or (q.queued_by = actor and (visibility_start is null or q.created_at >= visibility_start)))
  ), delivery as (
    select coalesce(nullif(o.bill_source_key,''),r.key,'outbox:' || o.id::text) as key,
      case when o.sale_id is not null then 'pos'
        when split_part(o.bill_source_key,':',1) in ('pos','xerox','sim','repair-advance','repair-delivery','income','exchange','return','sale-correction')
          then split_part(o.bill_source_key,':',1)
        else 'other' end as module,
      left(coalesce(nullif(o.bill_payload->>'reference',''),r.reference,nullif(o.bill_source_key,''),'Bill ' || o.id::text),180) as reference,
      r.operation_id, left(q.reference,180) as local_reference, o.created_at::text as recorded,
      'synced'::text as sync, o.status as telegram, o.id as outbox_id,
      nullif(btrim(o.telegram_message_id),'') is not null as text_sent, nullif(btrim(o.telegram_document_id),'') is not null as pdf_sent,
      o.status='pending' and not bot_connected as waiting_for_bot,
      o.status='pending' and bot_connected and o.attempts>0 as retry_scheduled,
      actor_role='owner' and o.status='failed' and coalesce(o.last_error,'') not like 'RESTORE_REVIEW_REQUIRED:%' as can_retry
    from public.telegram_outbox o
    left join relational r on r.key=coalesce(case when o.sale_id is not null then 'pos:' || o.sale_id::text end, o.bill_source_key)
    left join queue_rows q on q.operation_id=r.operation_id and q.queued_by=r.writer
    where o.store_id = p_store_id and (o.sale_id is not null or o.bill_source_key is not null or o.bill_payload is not null)
      and (shop_view or (coalesce(r.writer,o.counter_actor_id) = actor and (visibility_start is null or coalesce(r.created_at,o.created_at) >= visibility_start)))
      and (search_ref<>'' or o.created_at >= since_at or o.status is distinct from 'sent'
        or nullif(btrim(o.telegram_message_id),'') is null or nullif(btrim(o.telegram_document_id),'') is null)
  ), confirmed as (
    select r.key,r.module,coalesce(r.reference,r.key) as reference,r.operation_id,left(q.reference,180) as local_reference,r.created_at::text as recorded
    from visible_relational r
    left join queue_rows q on q.operation_id=r.operation_id and q.queued_by=r.writer
    where search_ref<>'' or r.created_at>=since_at
    union all select key,module,reference,null::text,null::text,recorded_at from recent_snapshots
  ), statuses as (
    select * from delivery
    union all
    select c.key,c.module,c.reference,c.operation_id,c.local_reference,c.recorded,'synced','missing',null::uuid,false,false,false,false,false
    from confirmed c where not exists (
      select 1 from public.telegram_outbox o where o.store_id=p_store_id
        and (o.bill_source_key=c.key or (c.module='pos' and 'pos:' || o.sale_id::text=c.key))
    )
    union all
    select case when q.operation='sale' then 'pos' else q.operation end || ':operation:' || q.operation_id,
      case when q.operation='sale' then 'pos' else q.operation end,
      left(coalesce(nullif(q.reference,''),q.operation_id),180),q.operation_id,null::text,q.created_at::text,
      case q.status when 'abandoned' then 'review' else q.status end,null::text,null::uuid,false,false,false,false,false
    from queue_rows q
    where q.status in ('pending','syncing','failed','abandoned') and q.operation_id is not null
      and not exists(select 1 from visible_relational r where r.operation_id=q.operation_id)
  ), selected as (
    select *, telegram='sent' and text_sent and pdf_sent as delivered
    from statuses
    where search_ref='' or strpos(lower(reference),search_ref)>0 or strpos(lower(local_reference),search_ref)>0
    order by (telegram='sent' and text_sent and pdf_sent) asc nulls first, recorded desc nulls last, key
    limit 251
  ), bounded as (
    select * from selected order by delivered asc nulls first, recorded desc nulls last, key limit 250
  )
  select jsonb_build_object(
    'truncated',(select count(*)=251 from selected),
    'bills',coalesce(jsonb_agg(jsonb_build_object(
      'key',key,'module',module,'reference',reference,'localReference',local_reference,'operationId',operation_id,
      'recordedAt',coalesce(recorded,''),'sync',sync,'telegram',telegram,'outboxId',outbox_id,
      'textSent',text_sent,'pdfSent',pdf_sent,'waitingForBot',waiting_for_bot,
      'retryScheduled',retry_scheduled,'canRetry',can_retry
    ) order by delivered asc nulls first, recorded desc nulls last, key),'[]'::jsonb)
  ) into result from bounded;
  return result;
end
$$;

revoke all on function public.read_counter_bill_status(uuid,text) from public, anon, authenticated;
grant execute on function public.read_counter_bill_status(uuid,text) to authenticated;
