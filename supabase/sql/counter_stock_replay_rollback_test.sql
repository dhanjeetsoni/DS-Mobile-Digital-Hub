-- Isolated synthetic Owner and Staff identities. Run inside BEGIN / ROLLBACK.
do $test$
declare
 owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); staff_session uuid:=gen_random_uuid();
 test_store uuid; test_product uuid:=gen_random_uuid(); original_id uuid; invoice_no text;
 owner_operation text:=gen_random_uuid()::text; staff_operation text:=gen_random_uuid()::text;
 lines jsonb; allocation jsonb:='{"cash":10.25,"upi":20.05,"card":9.45,"credit":10}';
 rejected boolean:=false; receipt jsonb; posting jsonb;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select new_id,'qa-counter-replay-'||new_id||'@example.invalid','authenticated','authenticated','{}',
        '{"shop_name":"Synthetic counter replay test"}',now(),now()
 from unnest(array[owner_id,staff_id]) new_id;
 select p.store_id into strict test_store from public.profiles p where p.id=owner_id;
 update public.profiles set role='staff',store_id=test_store,staff_name='Synthetic counter staff',access_enabled=true,access_mode='no_restriction'
 where id=staff_id;
 insert into auth.sessions(id,user_id,created_at,updated_at) values(staff_session,staff_id,now(),now());
 insert into public.products(id,store_id,sku,model,category,stock_qty,cost_price,selling_price,pending_cost)
 values(test_product,test_store,'QA-COUNTER-ONLY','Synthetic charger','Chargers & Cables',1,20,49.75,false);
 lines:=jsonb_build_array(jsonb_build_object('product_id',test_product,'quantity',1,'unit_price',49.75,
    'selected_imeis','[]'::jsonb,'is_gift',false,'warranty_enabled',false,'warranty_months',0,
    'warranty_start',null,'warranty_end',null));

 perform set_config('request.jwt.claim.sub',staff_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',staff_session)::text,true);
 set local role authenticated;
 invoice_no:=public.reserve_invoice_number(test_store,'QA',staff_operation);
 original_id:=public.atomic_complete_split_sale(test_store,invoice_no,'Synthetic Customer','0000000000','Split Payment',
    0,0,staff_operation,lines,39.75,10,allocation,false);
 if public.reserve_invoice_number(test_store,'QA',staff_operation) is distinct from invoice_no or
    public.atomic_complete_split_sale(test_store,invoice_no,'Synthetic Customer','0000000000','Split Payment',
       0,0,staff_operation,lines,39.75,10,allocation,false) is distinct from original_id then
   raise exception 'Staff replay did not recover original invoice and sale';
 end if;

 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 begin
   perform public.atomic_complete_sale_v2(test_store,public.reserve_invoice_number(test_store,'QA',owner_operation),
      null,null,'Cash',0,0,owner_operation,lines,49.75,0,null,null);
 exception when raise_exception then
   if sqlerrm not like 'insufficient inventory%' then raise; end if;
   rejected:=true;
 end;
 if not rejected then raise exception 'Another counter sold stock already used by the first counter';end if;
 posting:=public.post_pos_journal_invoice(invoice_no);
 if posting->>'status' is distinct from 'posted' then raise exception 'Unable to post staff receipt to the ledger: %',posting;end if;
 reset role;

 set constraints sale_telegram_bill_ensure immediate;
 select o.bill_payload into strict receipt from public.telegram_outbox o where o.sale_id=original_id;
 if receipt->'splitPayments' is distinct from allocation or (receipt->>'paid')::numeric is distinct from 39.75 or
    (receipt->>'due')::numeric is distinct from 10 then raise exception 'Telegram receipt does not match the counter allocation';end if;
 if (select p.stock_qty from public.products p where p.id=test_product) is distinct from 0 or
    (select sum(b.remaining_qty) from public.stock_batches b where b.product_id=test_product) is distinct from 0 then
   raise exception 'Checkout and its replay disagree with product or FIFO stock';
 end if;
 if (select count(*) from public.sales s where s.store_id=test_store)<>1 or
    (select count(*) from public.telegram_outbox o where o.store_id=test_store)<>1 then
   raise exception 'Expected exactly one sale and one queued bill';
 end if;
end $test$;
