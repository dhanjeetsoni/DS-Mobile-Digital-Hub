-- Run after the counter bill migration inside BEGIN / ROLLBACK.
do $test$
declare
  shop_owner uuid := gen_random_uuid(); writer uuid := gen_random_uuid(); peer uuid := gen_random_uuid();
  guest uuid := gen_random_uuid(); writer_session uuid:=gen_random_uuid(); peer_session uuid:=gen_random_uuid();
  shop uuid; another_shop uuid; legacy_bill uuid:=gen_random_uuid(); pos uuid:=gen_random_uuid();
  rows jsonb; today text:=to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD');
begin
  insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  select who,'qa-counter-status-'||who||'@example.invalid','authenticated','authenticated','{}',
    '{"shop_name":"Synthetic bill status fixture"}',now(),now()
  from unnest(array[shop_owner,writer,peer,guest]) who;

  select store_id into strict shop from public.profiles where id=shop_owner;
  select store_id into strict another_shop from public.profiles where id=guest;
  update public.profiles set role='staff',store_id=shop,staff_name='Same printed name',access_enabled=true,access_mode='no_restriction'
  where id in (writer,peer);
  insert into auth.sessions(id,user_id,created_at,updated_at) values(writer_session,writer,now(),now()),(peer_session,peer,now(),now());

  -- A historical service row predates the trusted writer field.
  insert into public.telegram_outbox(id,store_id,chat_id,message,status,attempts,bill_source_key,bill_payload,created_at)
  values(legacy_bill,shop,'','Sandbox legacy','failed',1,'income:legacy','{"reference":"LEGACY-REF","soldBy":"Same printed name","customer":"SENSITIVE"}',now() - interval '40 days');
  insert into public.telegram_outbox(id,store_id,chat_id,message,status,attempts,bill_source_key,bill_payload,created_at)
  values(gen_random_uuid(),another_shop,'','Sandbox unrelated','pending',0,'income:unrelated','{"reference":"UNRELATED"}',now());

  perform set_config('request.jwt.claim.sub',writer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',writer,'role','authenticated','session_id',writer_session)::text,true);
  insert into public.telegram_outbox(id,store_id,chat_id,message,status,attempts,bill_source_key,bill_payload,created_at,telegram_message_id)
  values(gen_random_uuid(),shop,'','Sandbox copy','sending',1,'xerox:writer','{"reference":"CYBER-WRITER","soldBy":"Same printed name","phone":"SENSITIVE"}',now(),'test-text');
  insert into public.sync_queue(store_id,operation_id,operation,operation_type,entity,status,queued_by,client_id,device_id,payload,created_at)
  values(shop,'POS-QUEUED','sale','sale','sales','abandoned',writer,'qa','qa','{"sale":{"invoiceNo":"OFF-QA"}}',now());

  perform set_config('request.jwt.claim.sub',peer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',peer,'role','authenticated','session_id',peer_session)::text,true);
  insert into public.telegram_outbox(id,store_id,chat_id,message,status,attempts,bill_source_key,bill_payload,created_at)
  values(gen_random_uuid(),shop,'','Sandbox peer','pending',0,'sim:peer','{"reference":"SIM-PEER","soldBy":"Same printed name"}',now());

  -- The database's creator can seed relational records without firing notices.
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{}',true);
  if exists(select 1 from public.store_state where store_id=shop) then
    update public.store_state set state=jsonb_build_object('extraIncome',jsonb_build_array(
      jsonb_build_object('id','missing-income','amount',25,'date',today),
      jsonb_build_object('id','negative-income','amount',-1,'date',today))) where store_id=shop;
  else
    insert into public.store_state(store_id,state,version,updated_by,updated_at)
    values(shop,jsonb_build_object('extraIncome',jsonb_build_array(
      jsonb_build_object('id','missing-income','amount',25,'date',today),
      jsonb_build_object('id','negative-income','amount',-1,'date',today))),1,shop_owner,now());
  end if;
  insert into public.sales(id,store_id,invoice_no,customer_name,total,payment_method,status,idempotency_key,created_by,created_at)
  values(pos,shop,'POS-MISSING','SENSITIVE',25,'Cash','Paid','POS-COMMITTED',writer,now());
  insert into public.sync_queue(store_id,operation_id,operation,operation_type,entity,status,queued_by,client_id,device_id,payload,created_at)
  values(shop,'POS-COMMITTED','sale','sale','sales','processed',writer,'qa','qa','{"sale":{"invoiceNo":"OFF-COMMITTED"}}',now());

  perform set_config('request.jwt.claim.sub',writer::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',writer,'role','authenticated','session_id',writer_session)::text,true);
  set local role authenticated;
  rows:=public.read_counter_bill_status(shop)->'bills';
  if jsonb_array_length(rows)<>3 or rows::text like '%SENSITIVE%' or rows::text like '%PEER%' or rows::text like '%LEGACY%' then
    raise exception 'Staff billing view leaked records or missed an assigned bill';
  end if;
  if not rows @> '[{"reference":"CYBER-WRITER","sync":"synced","telegram":"sending","textSent":true,"pdfSent":false,"canRetry":false}]'
    or not rows @> '[{"reference":"OFF-QA","sync":"review"}]'
    or not rows @> '[{"reference":"POS-MISSING","localReference":"OFF-COMMITTED","telegram":"missing"}]' then
    raise exception 'Staff bill status or temporary invoice mapping incorrect';
  end if;
  if jsonb_array_length(public.read_counter_bill_status(shop,'off-committed')->'bills')<>1 then raise exception 'Temporary reference search failed'; end if;
  begin
    perform public.read_counter_bill_status(another_shop);
    raise exception 'Foreign shop was readable';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub',shop_owner::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',shop_owner,'role','authenticated')::text,true);
  rows:=public.read_counter_bill_status(shop)->'bills';
  if not rows @> '[{"reference":"SIM-PEER","waitingForBot":true}]' or not rows @> '[{"reference":"LEGACY-REF","canRetry":true}]'
    or not rows @> '[{"reference":"INCOME-missing-income","telegram":"missing"}]'
    or rows::text like '%negative-income%' or rows::text like '%SENSITIVE%' or rows::text like '%UNRELATED%' then raise exception 'Owner billing status projection incorrect'; end if;
  if has_function_privilege('anon','public.read_counter_bill_status(uuid,text)','EXECUTE') then raise exception 'Anonymous billing access granted'; end if;
  reset role;
end
$test$;
