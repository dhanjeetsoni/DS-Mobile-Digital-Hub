-- Run inside BEGIN / ROLLBACK only.
do $test$ declare u uuid:=gen_random_uuid(); sid uuid; pid uuid; blocked boolean; begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values(u,'review-stock-ci-'||u::text||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"Synthetic pending stock test"}',now(),now());
 select store_id into sid from public.profiles where id=u;
 perform set_config('request.jwt.claim.sub',u::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
 insert into public.products(store_id,client_id,sku,model,brand,category,stock_qty,cost_price,selling_price,pending_cost,review_status) values(sid,'pending-ci','pending-ci','Synthetic cable','CI','Cable',2,0,80,true,'pending_review') returning id into pid;
 if exists(select 1 from public.products_staff_view where id=pid) then raise exception 'Pending product exposed'; end if;
 blocked:=false;begin perform public.set_product_review_status(sid,pid,true);exception when others then if sqlerrm not like '%Needs verification%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Unverified approval accepted';end if;
 blocked:=false;begin perform public.atomic_complete_sale(sid,'CI-PENDING','Synthetic','0000000000','Cash',0,0,'ci-pending-sale',jsonb_build_array(jsonb_build_object('product_id',pid,'quantity',1,'unit_price',80)));exception when others then if sqlerrm not like '%needs verification%' then raise;end if;blocked:=true;end;
 if not blocked or (select stock_qty from public.products where id=pid)<>2 or exists(select 1 from public.sales where store_id=sid) then raise exception 'Pending sale leaked effects';end if;
 update public.products set cost_price=50,pending_cost=false where id=pid;
 perform public.set_product_review_status(sid,pid,true);
 if (select review_status from public.products where id=pid)<>'live' or not exists(select 1 from public.products_staff_view where id=pid and stock_qty=2) or (select purchase_price from public.stock_batches where product_id=pid)<>50 then raise exception 'Approved stock mismatch'; end if;
end $test$;
