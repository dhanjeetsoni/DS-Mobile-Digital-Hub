-- Run as database administrator on an isolated production-schema rehearsal.
-- All fixture writes and role changes are rolled back.
begin;
insert into public.stores(id,name) values('10000000-0000-4000-8000-000000000001','Counter QA'),
 ('10000000-0000-4000-8000-000000000002','Other QA');
insert into public.profiles(id,store_id,role,full_name,access_enabled,access_mode) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner','QA Owner',true,'no_restriction'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','staff','QA Staff',true,'no_restriction');
insert into auth.sessions(id,user_id,created_at) values('20000000-0000-4000-8000-000000000003','20000000-0000-4000-8000-000000000002',now());
insert into public.products(id,store_id,client_id,model,stock_qty,cost_price,confidential_price,selling_price,review_status,is_mobile_phone,pending_cost) values
 ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','qa-cable','QA Cable',10,14.50,30,100,'live',false,false);
insert into public.purchases(id,store_id,supplier,invoice_ref,total,created_at) values
 ('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','QA Supplier','QA-PURCHASE',145,now());
insert into ds_purchase_review.drafts(id,store_id,created_by,source_hash,payload,status,purchase_id)
 values('40000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',
 repeat('a',64),'{}','posted','40000000-0000-4000-8000-000000000001');
insert into public.purchase_items(purchase_id,product_id,quantity,purchase_price) values
 ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',10,14.50);
insert into public.stock_batches(id,store_id,product_id,qty,remaining_qty,purchase_price,source,ref,created_at) values
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',10,10,14.50,'purchase','QA-PURCHASE',now());
insert into public.store_state(store_id,version,state) values
 ('10000000-0000-4000-8000-000000000001',1,'{"products":[{"id":"qa-cable","name":"QA Cable","stock":10}],"stockBatches":[{"id":"50000000-0000-4000-8000-000000000001","productId":"qa-cable","qty":10,"remainingQty":10,"purchasePrice":14.50,"supplier":"QA Supplier","source":"purchase","ref":"QA-PURCHASE","date":"2026-12-14"}],"suppliers":[{"id":"qa-supplier","name":"QA Supplier","totalPayable":145}]}');
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
do $$
declare
 shop constant uuid:='10000000-0000-4000-8000-000000000001';
 count_op constant uuid:='60000000-0000-4000-8000-000000000001';
 transfer constant uuid:='60000000-0000-4000-8000-000000000002';
 claim constant uuid:='60000000-0000-4000-8000-000000000003';
 replacement constant uuid:='60000000-0000-4000-8000-000000000004';
 credit constant uuid:='60000000-0000-4000-8000-000000000005';
 counts constant jsonb:='[{"productId":"qa-cable","expected":10,"counted":9}]';
begin
 if public.purchase_original_for_batch(shop,' qa supplier ','qa-purchase')->>'hash' is distinct from repeat('a',64)
 then raise exception 'Private bill original reference missing';end if;
 if public.post_owner_physical_count(shop,count_op,counts)<>2 or public.post_owner_physical_count(shop,count_op,counts)<>2 then
  raise exception 'Count receipt or retry mismatch';end if;
 begin
  perform public.post_owner_physical_count(shop,gen_random_uuid(),counts);
  raise exception 'Stale count accepted';
 exception when others then if sqlerrm not like 'Stock changed%' then raise;end if;end;
 perform public.transfer_counter_stock(shop,'qa-cable','Counter','Godown',2,'QA Receiver',transfer);
 perform public.transfer_counter_stock(shop,'qa-cable','Counter','Godown',2,'QA Receiver',transfer);
 if public.counter_location_stock(shop,'qa-cable')<>'{"Counter":7,"Godown":2}' then raise exception 'Stock moved twice';end if;
 perform public.dispatch_supplier_return(shop,'50000000-0000-4000-8000-000000000001',2,'QA-DISPATCH',claim);
 perform public.dispatch_supplier_return(shop,'50000000-0000-4000-8000-000000000001',2,'QA-DISPATCH',claim);
 perform public.resolve_supplier_return(shop,claim,'Replacement',1,0,'QA-REPLACEMENT',replacement);
 perform public.resolve_supplier_return(shop,claim,'Replacement',1,0,'QA-REPLACEMENT',replacement);
 perform public.resolve_supplier_return(shop,claim,'Credit note',1,14.50,'QA-CREDIT',credit);
 if (select amount from public.counter_supplier_funds where reference='QA-CREDIT')<>14.50 then raise exception 'Credit not linked';end if;
 if public.counter_location_stock(shop,'qa-cable')<>'{"Counter":6,"Godown":2}' then raise exception 'Supplier quantities wrong';end if;
 insert into public.counter_party_dates(store_id,kind,party_id,promised,follow_up) values(shop,'customer','qa-party',current_date,current_date+1);
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","session_id":"20000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
set local role authenticated;
do $$
declare shop constant uuid:='10000000-0000-4000-8000-000000000001';
begin
 if exists(select 1 from public.counter_party_dates) or exists(select 1 from public.counter_supplier_returns)
 then raise exception 'Staff can see private registers';end if;
 begin
  perform public.post_owner_physical_count(shop,gen_random_uuid(),'[{"productId":"qa-cable","expected":8,"counted":9}]');
  raise exception 'Staff posted stock count';
 exception when others then if sqlerrm<>'Owner login required' then raise;end if;end;
 perform public.request_counter_price(shop,'qa-cable',25,1,'60000000-0000-4000-8000-000000000006');
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
set local role authenticated;
select public.decide_counter_price('10000000-0000-4000-8000-000000000001','60000000-0000-4000-8000-000000000006',true);
reset role;
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","session_id":"20000000-0000-4000-8000-000000000003","role":"authenticated"}',true);
set local role authenticated;
do $$
declare shop constant uuid:='10000000-0000-4000-8000-000000000001';
 item constant jsonb:='[{"product_id":"30000000-0000-4000-8000-000000000001","quantity":1,"unit_price":25,"price_approval":"60000000-0000-4000-8000-000000000006"}]';
 sale_id uuid;
begin
 sale_id:=public.atomic_complete_sale(shop,'QA-APPROVED',null,null,'Cash',0,0,'qa-approval-sale',item);
 if sale_id is distinct from public.atomic_complete_sale(shop,'QA-APPROVED',null,null,'Cash',0,0,'qa-approval-sale',item) then raise exception 'Sale retry changed its receipt';end if;
 begin
  perform public.atomic_complete_sale(shop,'QA-REUSED',null,null,'Cash',0,0,'qa-reuse',item);
  raise exception 'Approval used twice';
 exception when others then if sqlerrm not like 'selling price invalid%' then raise;end if;end;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated"}',true);
insert into public.sales(id,store_id,invoice_no,payment_method,subtotal,amount_paid,due_amount,total,status,original_split_receipt)
 values('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','QA-SPLIT','Split Payment',100,100,0,100,'Paid','{"amounts":{"cash":40,"upi":60,"card":0,"credit":0}}');
insert into public.sale_items(sale_id,product_id,quantity,unit_price,cost_price)
 values('70000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001',2,50,14.5);
set local role authenticated;
do $$
declare shop constant uuid:='10000000-0000-4000-8000-000000000001'; sale constant uuid:='70000000-0000-4000-8000-000000000001';
 good constant jsonb:='[{"product_id":"30000000-0000-4000-8000-000000000001","quantity":1,"unit_price":50,"refund_amount":50,"stock_disposition":"damaged","refund_allocation":{"cash":40,"upi":10,"card":0,"upiRef":"QA-UTR"}}]';
begin
 perform public.record_return(shop,sale,'QA-REFUND',null,'partial','QA','Original split payment','',good,'qa-refund');
 perform public.record_return(shop,sale,'QA-REFUND',null,'partial','QA','Original split payment','',good,'qa-refund');
 begin
  perform public.record_return(shop,sale,'QA-REFUND-2',null,'partial','QA','Original split payment','',good,'qa-refund-2');
  raise exception 'Second refund exceeded original channel';
 exception when others then if sqlerrm<>'refund amount exceeds original channel' then raise;end if;end;
end $$;
reset role;
set constraints all immediate;
do $$
begin
 if (select count(*) from public.returns where return_no='QA-REFUND')<>1 then raise exception 'Return was duplicated';end if;
 if (select bill_payload->>'total' from public.telegram_outbox where bill_source_key='return:qa-refund')::numeric is distinct from 50::numeric then
  raise exception 'Telegram refund amount mismatch';end if;
end $$;
do $$
declare shop constant uuid:='10000000-0000-4000-8000-000000000001'; checkpoint jsonb;
begin
 checkpoint:=ds_counter_inventory.capture_registers(shop);
 if ds_counter_inventory.register_count(checkpoint)<>9 then raise exception 'Incomplete counter backup: %',checkpoint;end if;
 begin
  perform ds_counter_inventory.restore_registers(shop,null,false);
  raise exception 'Legacy restore did not protect recorded location movements';
 exception when others then
  if sqlerrm not like 'Legacy checkpoint lacks counter registers%' then raise;end if;
 end;
 perform ds_counter_inventory.restore_registers(shop,null,true);
 if ds_counter_inventory.register_count(ds_counter_inventory.capture_registers(shop))<>0 then
  raise exception 'Reset left counter register rows behind';end if;
 perform ds_counter_inventory.restore_registers(shop,checkpoint,false);
 if ds_counter_inventory.capture_registers(shop)<>checkpoint then raise exception 'Counter register checkpoint did not round-trip';end if;
 update public.counter_price_requests set status='approved' where store_id=shop;
 checkpoint:=ds_counter_inventory.capture_registers(shop);
 perform ds_counter_inventory.restore_registers(shop,checkpoint,false);
 if exists(select 1 from public.counter_price_requests where store_id=shop and status in ('pending','approved')) then
  raise exception 'Restore reactivated a price approval';end if;
end $$;
rollback;
