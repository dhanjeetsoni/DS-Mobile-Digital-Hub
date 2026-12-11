-- Execute with the migrations installed inside a BEGIN / ROLLBACK transaction.
-- Only newly generated identities and their isolated shop participate.
do $test$
declare
 owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); peer_id uuid:=gen_random_uuid();
 sid uuid; staff_session uuid:=gen_random_uuid(); peer_session uuid:=gen_random_uuid();
 doc jsonb; visible jsonb; attendance jsonb; own_shift jsonb; job jsonb; payload jsonb; v bigint;
 today text:=(now() at time zone 'Asia/Kolkata')::date::text;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select id,'qa-'||id||'@example.invalid','authenticated','authenticated','{}',
   '{"shop_name":"Receipt and attendance regression fixture"}',now(),now() from unnest(array[owner_id,staff_id,peer_id]) id;
 select store_id into strict sid from public.profiles where id=owner_id;
 update public.profiles set role='staff',store_id=sid,staff_name=case when id=staff_id then 'Counter' else 'Second counter' end,
   access_enabled=true,access_mode='no_restriction' where id in (staff_id,peer_id);
 insert into auth.sessions(id,user_id,created_at,updated_at) values(staff_session,staff_id,now(),now()),(peer_session,peer_id,now(),now());
 attendance:=jsonb_build_array(jsonb_build_object('id','legacy','staffName','Legacy','verifiedByOwner',true),
   jsonb_build_object('id','peer','staffId',peer_id,'staffName','Second counter','verifiedByOwner',true));
 update public.store_state set state=jsonb_build_object('staffAttendance',attendance) where store_id=sid;
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',staff_session)::text,true);
 set local role authenticated;
 doc:=public.load_scoped_store_state();
 if doc#>'{state,staffAttendance}' is distinct from '[]'::jsonb then raise exception 'Other staff attendance visible'; end if;
 own_shift:=jsonb_build_object('id','att_'||gen_random_uuid(),'staffId',staff_id,'staffName','Counter','status','Present','inTime','09:00','date',today,'gallaOpeningVerified',0);
 v:=public.save_store_state_scoped(sid,staff_id,jsonb_set(doc->'state','{staffAttendance}',jsonb_build_array(own_shift)),(doc->>'version')::bigint);
 doc:=public.load_scoped_store_state();
 if jsonb_array_length(doc#>'{state,staffAttendance}')<>1 or doc#>>'{state,staffAttendance,0,staffName}' is distinct from 'Counter' then raise exception 'Self shift not visible'; end if;
 own_shift:=own_shift||'{"status":"Handover Completed","outTime":"17:15","gallaClosingHandover":120.45}';
 job:=jsonb_build_object('id','qa-repair','jobNo','QA-REPAIR','receivedDate',today,'status','Received','estCost',999,'advance',100,'advancePaymentMethod','UPI');
 visible:=(doc->'state')||jsonb_build_object('staffAttendance',jsonb_build_array(own_shift),'jobs',jsonb_build_array(job));
 v:=public.save_store_state_scoped(sid,staff_id,visible,v);
 -- Older clients omitted attendance entirely. A reconnect must preserve it.
 visible:=visible-'staffAttendance';
 v:=public.save_store_state_scoped(sid,staff_id,visible,v);
 perform set_config('request.jwt.claim.sub',peer_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',peer_id,'role','authenticated','session_id',peer_session)::text,true);
 doc:=public.load_scoped_store_state();
 if jsonb_array_length(doc#>'{state,staffAttendance}')<>1 or doc#>>'{state,staffAttendance,0,id}' is distinct from 'peer' then raise exception 'Peer projection incorrect'; end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 doc:=public.load_scoped_store_state(); attendance:=doc#>'{state,staffAttendance}';
 if jsonb_array_length(attendance)<>3 or attendance#>>'{2,gallaClosingHandover}' is distinct from '120.45' then raise exception 'Register lost handover';end if;
 attendance:=jsonb_set(attendance,'{2,voidedAt}',to_jsonb(now()));
 v:=public.save_store_state_scoped(sid,owner_id,jsonb_set(doc->'state','{staffAttendance}',attendance),v);
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',staff_session)::text,true);
 v:=public.save_store_state_scoped(sid,staff_id,visible||jsonb_build_object('staffAttendance',jsonb_build_array(own_shift)),v);
 if public.load_scoped_store_state()#>>'{state,staffAttendance,0,voidedAt}' is null then raise exception 'Replay erased owner correction';end if;
 reset role;
 select bill_payload into strict payload from public.telegram_outbox where store_id=sid and bill_source_key='repair-advance:qa-repair';
 if payload->>'payment' is distinct from 'UPI' or (payload->>'total')::numeric<>100 then raise exception 'Wrong advance receipt';end if;
 job:=job||jsonb_build_object('status','Delivered','deliveredDate',today);
 update public.store_state set state=jsonb_set(state,'{jobs}',jsonb_build_array(job)) where store_id=sid;
 if exists(select 1 from public.telegram_outbox where store_id=sid and bill_source_key='repair-delivery:qa-repair') then raise exception 'Estimate generated a bill';end if;
 job:=job||'{"finalCharge":450.50,"deliveryPaymentMethod":"Cash"}';
 update public.store_state set state=jsonb_set(state,'{jobs}',jsonb_build_array(job)) where store_id=sid;
 update public.store_state set state=state where store_id=sid;
 select bill_payload into strict payload from public.telegram_outbox where store_id=sid and bill_source_key='repair-delivery:qa-repair';
 if (payload->>'total')::numeric<>450.50 or payload->>'payment' is distinct from 'Cash' or strpos(payload->>'kind','Balance INR 350.50')=0 then raise exception 'Delivery balance or method incorrect';end if;
 if (select count(*) from public.telegram_outbox where store_id=sid and bill_source_key like 'repair-%')<>2 then raise exception 'Duplicated repair receipt';end if;
end $test$;
