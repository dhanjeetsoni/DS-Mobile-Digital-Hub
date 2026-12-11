-- Run inside BEGIN / ROLLBACK against an isolated test environment; never commit fixtures.

do $test$
declare u uuid:=gen_random_uuid(); other_u uuid:=gen_random_uuid(); sid uuid; did uuid; bill jsonb; invalid_bill jsonb; d jsonb; result jsonb; pid uuid; ver bigint; denied boolean;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 values(u,'purchase-review-ci-'||u::text||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"Synthetic purchase review rollback"}',now(),now()),
 (other_u,'purchase-review-ci-'||other_u::text||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"Synthetic other store rollback"}',now(),now());
 select store_id into sid from public.profiles where id=u;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 bill:=jsonb_build_object('supplier','Synthetic Supplier','invoiceRef','CI-ROLLBACK-ONLY','invoiceDate',(now() at time zone 'Asia/Kolkata')::date,'billTotal',250,'payment','Purchased on Credit (Udhaar)','reviewed',true,'lines',jsonb_build_array(
 jsonb_build_object('name','Synthetic Cable','brand','CI','category','Cable','quantity',2,'landedCost',50,'sellingPrice',80,'confidentialPrice',60,'mrp',100,'photo','','photoVerified',false,'verified',true,'serialized',false),
 jsonb_build_object('name','Synthetic Fan','brand','CI','category','Electronics','quantity',1,'landedCost',150,'sellingPrice',200,'confidentialPrice',170,'mrp',250,'photo','','photoVerified',false,'verified',true,'serialized',false)));
 d:=public.save_purchase_bill_review(null,null,repeat('a',64),bill); did:=(d->>'id')::uuid;
 if d->>'status'<>'needs_verification' or exists(select 1 from public.products where store_id=sid) or exists(select 1 from public.purchases where store_id=sid) then raise exception 'Draft leaked into live inventory'; end if;
 if (public.save_purchase_bill_review(null,null,repeat('a',64),bill)->>'id')::uuid<>did then raise exception 'Duplicate image did not deduplicate'; end if;
 if jsonb_array_length(public.list_purchase_bill_reviews())<>1 then raise exception 'Draft list incorrect'; end if;
 perform set_config('request.jwt.claim.sub',other_u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other_u,'role','authenticated')::text,true);
 denied:=false; begin perform public.get_purchase_bill_review(did); exception when others then denied:=true; end;
 if not denied or jsonb_array_length(public.list_purchase_bill_reviews())<>0 then raise exception 'Cross-store data leak'; end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 denied:=false; begin perform public.save_purchase_bill_review(did,0,repeat('a',64),bill); exception when others then denied:=true; end;
 if not denied then raise exception 'Stale revision accepted'; end if;
 invalid_bill:=jsonb_set(bill,'{billTotal}','251');
 d:=public.save_purchase_bill_review(did,1,repeat('a',64),invalid_bill);
 denied:=false; begin perform public.post_purchase_bill_review(did,2); exception when others then if sqlerrm not like '%line total%' then raise; end if; denied:=true; end;
 if not denied or exists(select 1 from public.products where store_id=sid) or exists(select 1 from public.purchases where store_id=sid) then raise exception 'Invalid total produced side effects'; end if;
 d:=public.save_purchase_bill_review(did,2,repeat('a',64),bill);
 result:=public.post_purchase_bill_review(did,3); pid:=(result->>'purchaseId')::uuid;
 if (select count(*) from public.purchases where store_id=sid and id=pid and total=250 and supplier_id is not null)<>1 then raise exception 'Purchase was not posted correctly'; end if;
 if (select count(*) from public.products where store_id=sid and review_status='live')<>2 or (select sum(stock_qty) from public.products where store_id=sid)<>3 then raise exception 'Incorrect live stock'; end if;
 if (select count(*) from public.stock_batches where store_id=sid and source='purchase')<>2 or (select sum(remaining_qty*purchase_price) from public.stock_batches where store_id=sid)<>250 then raise exception 'Incorrect FIFO stock'; end if;
 if (select jsonb_array_length(state->'purchases') from public.store_state where store_id=sid)<>2 or (select jsonb_array_length(state->'products') from public.store_state where store_id=sid)<>2 then raise exception 'Snapshot not updated'; end if;
 if (select (state->'suppliers'->0->>'totalPayable')::numeric from public.store_state where store_id=sid)<>250 then raise exception 'Supplier payable missing'; end if;
 if (public.post_purchase_bill_review(did,3)->>'purchaseId')::uuid<>pid or (select count(*) from public.purchases where store_id=sid)<>1 then raise exception 'Duplicate posting'; end if;
 if has_function_privilege('anon','public.list_purchase_bill_reviews()','execute') or has_table_privilege('authenticated','ds_purchase_review.drafts','select') then raise exception 'Draft grants too broad'; end if;
 -- Profile role check independently blocks staff, even before session validation.
 update public.profiles set role='staff' where id=other_u;
 perform set_config('request.jwt.claim.sub',other_u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other_u,'role','authenticated')::text,true);
 denied:=false; begin perform public.list_purchase_bill_reviews(); exception when insufficient_privilege then denied:=true; end;
 if not denied then raise exception 'Staff read drafts'; end if;
end $test$;
