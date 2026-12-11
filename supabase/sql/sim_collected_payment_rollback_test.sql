-- Synthetic shop and staff member. Execute inside a transaction and roll back.
do $test$
declare
 owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); session_id uuid:=gen_random_uuid();
 sid uuid; key text:='sim_'||gen_random_uuid(); unpaid_key text:='sim_'||gen_random_uuid();
 ticket jsonb; plan jsonb; scoped jsonb; v bigint; payload jsonb; rejected boolean:=false;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select id,'qa-sim-'||id||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"SIM payment regression"}',now(),now()
 from unnest(array[owner_id,staff_id]) id;
 select store_id into strict sid from public.profiles where id=owner_id;
 update public.profiles set role='staff',store_id=sid,access_enabled=true,access_mode='no_restriction' where id=staff_id;
 insert into auth.sessions(id,user_id,created_at,updated_at) values(session_id,staff_id,now(),now());
 plan:=jsonb_build_object('id',unpaid_key,'actNo','QA-PLAN','date',(now() at time zone 'Asia/Kolkata')::date,
    'operator','Jio','type','New SIM','frcAmount',299,'targetCommission',120);
 ticket:=plan||jsonb_build_object('id',key,'actNo','QA-PAID','collection',jsonb_build_object('amount',279.75,'method','Card'));
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',session_id)::text,true);
 set local role authenticated;
 scoped:=public.load_scoped_store_state();
 v:=public.save_store_state_scoped(sid,staff_id,jsonb_set(scoped->'state','{simActivations}',jsonb_build_array(ticket,plan),true),(scoped->>'version')::bigint);
 scoped:=public.load_scoped_store_state();
 v:=public.save_store_state_scoped(sid,staff_id,scoped->'state',v);
 begin
  perform public.save_store_state_scoped(sid,staff_id,jsonb_set(scoped->'state','{simActivations,0,collection,amount}','1'),v);
 exception when raise_exception then if sqlerrm<>'Recorded SIM payments must be retained' then raise;end if;rejected:=true;end;
 if not rejected then raise exception 'Paid activation was repriced';end if;
 reset role;
 select bill_payload into strict payload from public.telegram_outbox where store_id=sid and bill_source_key='sim:'||key;
 if payload->>'kind' is distinct from 'SIM activation payment receipt' or payload->>'payment' is distinct from 'Card'
  or (payload->>'total')::numeric is distinct from 279.75 then raise exception 'SIM receipt did not capture the actual collection';end if;
 select bill_payload into strict payload from public.telegram_outbox where store_id=sid and bill_source_key='sim:'||unpaid_key;
 if payload->>'payment' is distinct from 'Customer payment not recorded' then raise exception 'Unpaid plan represented as collected';end if;
end $test$;
