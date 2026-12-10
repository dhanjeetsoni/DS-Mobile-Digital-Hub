-- Run after installing the migration, inside a rolled-back transaction.
do $test$
declare
 owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
 shop_id uuid; other_shop uuid; invoice text:='QA-PORTAL'; other_invoice text:='QA-FOREIGN'; sess uuid:=gen_random_uuid();
 portal_day date:=(now() at time zone 'Asia/Kolkata')::date; irn text:=repeat('b',64);
 doc jsonb; rejected boolean;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select id,'qa-gst-'||id||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"GST document reference regression"}',now(),now()
 from unnest(array[owner_id,staff_id,other_id]) id;
 select store_id into strict shop_id from public.profiles where id=owner_id;
 select store_id into strict other_shop from public.profiles where id=other_id;
 update public.profiles set role='staff',store_id=shop_id,access_enabled=true,access_mode='no_restriction' where id=staff_id;
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sess,staff_id,now(),now());
 insert into public.sales(store_id,invoice_no,created_by,total)
 values(shop_id,invoice,owner_id,100),(other_shop,other_invoice,other_id,100);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 set local role authenticated;
 doc:=public.gst_portal_reference_register(invoice,'e_invoice',irn,portal_day,'1234567890123456');
 if jsonb_array_length(doc->'references')<>1 or doc#>>'{references,0,reference}' is distinct from irn then raise exception 'IRN was not recorded';end if;
 doc:=public.gst_portal_reference_register(invoice,'e_invoice',upper(irn),portal_day,'1234567890123456');
 if jsonb_array_length(doc->'references')<>1 then raise exception 'Duplicate reference on replay';end if;
 doc:=public.gst_portal_reference_register(invoice,'e_way_bill','100000000001',portal_day);
 if jsonb_array_length(doc->'references')<>2 then raise exception 'E-way bill was not recorded';end if;
 doc:=public.gst_portal_reference_register(invoice,'e_way_bill','100000000001',p_void_reason=>'Entered against an incorrect document');
 if not exists(select 1 from jsonb_array_elements(doc->'references') r where r->>'kind'='e_way_bill' and r->>'voidedAt' is not null) then raise exception 'Withdrawal history missing';end if;
 doc:=public.gst_portal_reference_register(invoice,'e_way_bill','100000000002',portal_day);
 if jsonb_array_length(doc->'references')<>3 then raise exception 'Replacement lost history';end if;
 rejected:=false;
 begin
  perform public.gst_portal_reference_register(other_invoice);
 exception when raise_exception then if sqlerrm<>'Confirmed invoice not found for this shop' then raise;end if;rejected:=true;end;
 if not rejected then raise exception 'Cross-shop invoice visible';end if;
 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',sess)::text,true);
 rejected:=false;
 begin
  perform public.gst_portal_reference_register(invoice);
 exception when raise_exception then if sqlerrm<>'Owner or manager access required' then raise;end if;rejected:=true;end;
 if not rejected then raise exception 'Staff can read statutory register';end if;
 reset role;
 if has_table_privilege('authenticated','ds_recovery.gst_portal_references','select') or
    has_function_privilege('anon','public.gst_portal_reference_register(text,text,text,date,text,text)','execute') then raise exception 'Private references exposed';end if;
 if (select count(*) from public.sales where store_id=shop_id)<>1 or
    (select total from public.sales where store_id=shop_id and invoice_no=invoice)<>100 then raise exception 'Existing sales changed';end if;
end $test$;
