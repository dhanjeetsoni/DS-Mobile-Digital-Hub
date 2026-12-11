-- Metadata-only RLS test, run inside BEGIN / ROLLBACK.
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); sess uuid:=gen_random_uuid(); sid uuid; d uuid; path text; blocked boolean; n integer;
begin
 insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
 select u,'archive-ci-'||u::text||'@example.invalid','authenticated','authenticated','{}','{"shop_name":"Archive isolated test"}',now(),now() from unnest(array[a,b,c]) u;
 select store_id into sid from public.profiles where id=a;
 update public.profiles set store_id=sid,role='staff',access_enabled=true,access_mode='no_restriction' where id=c;
 insert into auth.sessions(id,user_id,created_at,updated_at) values(sess,c,now(),now());
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 d:=(public.save_purchase_bill_review(null,null,repeat('b',64),'{"lines":[]}'::jsonb)->>'id')::uuid;
 path:=sid::text||'/'||d::text||'/'||repeat('b',64);
 if not ds_purchase_review.archive_access(path,'read') or ds_purchase_review.archive_access(path||'x','read') then raise exception 'Owner path check failed'; end if;
 execute 'set local role authenticated';
 insert into storage.objects(bucket_id,name,owner_id) values('purchase-bill-originals',path,a::text);
 select count(*) into n from storage.objects where bucket_id='purchase-bill-originals' and name=path;
 if n<>1 then raise exception 'Owner cannot read archive metadata';end if;
 update storage.objects set user_metadata='{"test":true}' where bucket_id='purchase-bill-originals' and name=path;
 get diagnostics n=row_count;if n<>0 then raise exception 'Archive update unexpectedly allowed';end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 execute 'set local role authenticated';
 select count(*) into n from storage.objects where bucket_id='purchase-bill-originals' and name=path;
 if n<>0 then raise exception 'Cross-store archive read leak';end if;
 blocked:=false;begin insert into storage.objects(bucket_id,name,owner_id) values('purchase-bill-originals',path||'x',b::text);exception when insufficient_privilege then blocked:=true;end;
 if not blocked then raise exception 'Cross-store upload allowed';end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',c::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'role','authenticated','session_id',sess)::text,true);
 if not public.current_account_allowed() then raise exception 'Staff fixture not active';end if;
 execute 'set local role authenticated';
 select count(*) into n from storage.objects where bucket_id='purchase-bill-originals' and name=path;
 if n<>0 or ds_purchase_review.archive_access(path,'delete') then raise exception 'Staff archive access leak';end if;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 blocked:=false;begin perform public.discard_purchase_bill_review(d,1);exception when others then if sqlerrm not like '%Remove original%' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Orphan attachment allowed';end if;
 update ds_purchase_review.drafts set status='posted' where id=d;
 if ds_purchase_review.archive_access(path,'delete') then raise exception 'Posted archive deletion allowed';end if;
end $$;