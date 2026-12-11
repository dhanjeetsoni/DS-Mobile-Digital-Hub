-- Run in a transaction and roll back. Two synthetic identities and a new shop only.
do $test$
declare
 own uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid();
 sid uuid; pid uuid:=gen_random_uuid(); product_key text:='part_'||gen_random_uuid(); jid text:='job_'||gen_random_uuid();
 ticket jsonb; doc jsonb; v bigint; rejected boolean:=false; remaining numeric; saved jsonb;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select id,'qa-part-'||id||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"Repair stock regression"}',now(),now() from unnest(array[own,staff]) id;
 select store_id into strict sid from public.profiles where id=own;
 update public.profiles set role='staff',store_id=sid,staff_name='Repair desk',access_enabled=true,access_mode='no_restriction' where id=staff;
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sess,staff,now(),now());
 insert into public.products(id,store_id,client_id,sku,model,category,cost_price,stock_qty,pending_cost,selling_price)
 values(pid,sid,product_key,'QA-SPARE','Screen','Repair Parts',30.75,1,false,60);
 ticket:=jsonb_build_object('id',jid,'jobNo','QA-1','status','Received','estCost',20,'advance',0,'receivedDate',current_date,
 'stockReceiptVersion',1,'sparePartsDeducted',jsonb_build_array(jsonb_build_object('productId',product_key,'qty',1,'costPrice',1)));
 perform set_config('request.jwt.claim.sub',staff::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff,'role','authenticated','session_id',sess)::text,true);
 set local role authenticated;
 doc:=public.load_scoped_store_state();
 v:=public.save_store_state_scoped(sid,staff,jsonb_set(doc->'state','{jobs}',jsonb_build_array(ticket)),(doc->>'version')::bigint);
 doc:=public.load_scoped_store_state();
 if doc#>>'{state,jobs,0,partsCostTotal}' is not null then raise exception 'Private part cost visible to staff';end if;
 v:=public.save_store_state_scoped(sid,staff,doc->'state',v);
 begin
  perform public.save_store_state_scoped(sid,staff,jsonb_set(doc->'state','{jobs}',(doc#>'{state,jobs}')||jsonb_build_array(ticket||jsonb_build_object('id','job_'||gen_random_uuid()))),v);
 exception when raise_exception then if sqlerrm<>'Repair spare is out of stock' then raise;end if; rejected:=true;end;
 if not rejected then raise exception 'A second ticket spent the last part';end if;
 rejected:=false;
 begin
  perform public.save_store_state_scoped(sid,staff,jsonb_set(doc->'state','{jobs}','[]'),v);
 exception when raise_exception then if sqlerrm<>'A repair with issued stock cannot be removed' then raise;end if; rejected:=true;end;
 if not rejected then raise exception 'Confirmed job disappeared';end if;
 reset role;
 select state into saved from public.store_state where store_id=sid;
 if (saved#>>'{jobs,0,partsCostTotal}')::numeric is distinct from 30.75 or (saved#>>'{jobs,0,laborProfit}')::numeric is distinct from -10.75 then raise exception 'Owner FIFO margin incorrect';end if;
 select stock_qty into remaining from public.products where id=pid;
 if remaining<>0 or (select sum(remaining_qty) from public.stock_batches where store_id=sid and product_id=pid)<>0 then raise exception 'Relational stock differs';end if;
 if (select count(*) from public.stock_movements where store_id=sid and movement_type='repair_issue' and quantity=-1)<>1 or jsonb_array_length(saved->'jobs')<>1 then raise exception 'Receipt replay changed inventory';end if;
 if has_table_privilege('authenticated','ds_recovery.repair_part_issues','select') or has_table_privilege('anon','ds_recovery.repair_part_issues','insert') then raise exception 'Private receipt accessible';end if;
end $test$;
