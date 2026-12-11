-- Synthetic store only. Run inside BEGIN / ROLLBACK after the split migration.
do $test$
declare
 owner_id uuid:=gen_random_uuid(); sid uuid; sale_id uuid; invoice text; op text:=gen_random_uuid()::text;
 parts jsonb:='{"cash":10.25,"upi":20.05,"card":29.70,"credit":40}';
 items jsonb:='[{"is_service":true,"service_name":"QA printing","quantity":1,"unit_price":100}]';
 receipt jsonb; result jsonb; journal jsonb; rejected boolean;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(owner_id,'qa-split-'||owner_id||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"Split receipt regression"}',now(),now());
 select store_id into strict sid from public.profiles where id=owner_id;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
 set local role authenticated;
 invoice:=public.reserve_invoice_number(sid,'QA',op);
 rejected:=false;
 begin
  perform public.atomic_complete_split_sale(sid,invoice,'QA','0000000000','Split Payment',0,0,op,items,60,40,parts||'{"cash":10.251}',false);
 exception when raise_exception then if sqlerrm<>'Invalid split payment amount' then raise;end if;rejected:=true;end;
 if not rejected then raise exception 'Fractional paise accepted';end if;
 sale_id:=public.atomic_complete_split_sale(sid,invoice,'QA','0000000000','Split Payment',0,0,op,items,60,40,parts,false);
 if public.atomic_complete_split_sale(sid,invoice,'QA','0000000000','Split Payment',0,0,op,items,60,40,parts,false) is distinct from sale_id then raise exception 'Replay changed sale';end if;
 rejected:=false;
 begin
  perform public.atomic_complete_split_sale(sid,invoice,'QA','0000000000','Split Payment',0,0,op,items,60,40,parts||'{"cash":20.25,"upi":10.05}',false);
 exception when raise_exception then if sqlerrm<>'Conflicting checkout replay' then raise;end if;rejected:=true;end;
 if not rejected then raise exception 'Changed allocation accepted on replay';end if;
 result:=public.post_pos_journal_invoice(invoice);
 if result->>'status' is distinct from 'posted' then raise exception 'Split journal failed: %',result;end if;
 if public.post_pos_journal_invoice(invoice)->>'status' is distinct from 'unchanged' then raise exception 'Split journal replay did not deduplicate';end if;
 reset role;
 set constraints sale_telegram_bill_ensure immediate;
 select o.bill_payload into strict receipt from public.telegram_outbox o where o.store_id=sid and o.sale_id=(
   select s.id from public.sales s where s.store_id=sid and s.invoice_no=invoice);
 if receipt->'splitPayments' is distinct from parts or (receipt->>'total')::numeric is distinct from 100 then raise exception 'Frozen receipt differs from allocation';end if;
 select e.lines into strict journal from ds_accounting.pos_events e where e.store_id=sid and e.source_id=(select s.id from public.sales s where s.store_id=sid and s.invoice_no=invoice);
 if not (journal @> '[{"account":"Cash","debit":10.25},{"account":"Online payment clearing","debit":49.75},{"account":"Customer receivables","debit":40},{"account":"Sales revenue","credit":100}]')
 then raise exception 'Split journal accounts differ: %',journal;end if;
 if (select count(*) from public.sales s where s.store_id=sid)<>1 then raise exception 'Duplicate sale';end if;
 if has_function_privilege('anon','public.atomic_complete_split_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb,numeric,numeric,jsonb,boolean)','execute') then raise exception 'Unexpected anonymous execute';end if;
end $test$;
