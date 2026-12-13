-- Run inside a transaction against an isolated database after the migration.
-- Every fixture row is temporary and no real file is uploaded.
create temporary table bill_photo_fixture (
  shop uuid, other_shop uuid, owner_id uuid, staff_id uuid, other_staff uuid,
  other_owner uuid, sale_id uuid, other_sale uuid, staff_session uuid, peer_session uuid, owned_path text, other_path text
);

insert into bill_photo_fixture
  select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
    gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),null,null;
update bill_photo_fixture set
  owned_path=shop||'/'||sale_id||'/'||gen_random_uuid()||'.jpg',
  other_path=shop||'/'||other_sale||'/'||gen_random_uuid()||'.jpg';

insert into public.profiles(id,store_id,role,access_enabled,access_mode)
select ids.id,ids.store_id,ids.role,true,'no_restriction'
from bill_photo_fixture f
cross join lateral (values
  (f.owner_id,f.shop,'owner'),(f.staff_id,f.shop,'staff'),
  (f.other_staff,f.shop,'staff'),(f.other_owner,f.other_shop,'owner')
) ids(id,store_id,role);

insert into auth.sessions(id,user_id,created_at,updated_at)
select staff_session,staff_id,now(),now() from bill_photo_fixture
union all select peer_session,other_staff,now(),now() from bill_photo_fixture;

insert into public.sales(id,store_id,invoice_no,created_by,created_at)
select sale_id,shop,'PHOTO-01',staff_id,now() from bill_photo_fixture
union all
select other_sale,shop,'PHOTO-02',other_staff,now() from bill_photo_fixture;

grant select on bill_photo_fixture to authenticated,anon;

-- Simulate a permissive unrelated Storage policy and exercise the RLS
-- commands directly. The private bucket must still restrict access.
create policy bill_photo_fixture_broad_policy on storage.objects to authenticated,anon
using (true) with check (true);

set local role authenticated;
select set_config('request.jwt.claim.sub',staff_id::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'session_id',staff_session)::text,true) from bill_photo_fixture;
insert into storage.objects(bucket_id,name) select 'sale-bill-photos',owned_path from bill_photo_fixture;
do $$
declare f record; moved int;
begin
  select * into f from bill_photo_fixture;
  if (select count(*) from storage.objects where name=f.owned_path)<>1 then raise exception 'Staff cannot read own attachment'; end if;
  begin
    insert into storage.objects(bucket_id,name) values ('sale-bill-photos',f.other_path);
    raise exception 'Staff can attach to another user sale';
  exception when insufficient_privilege then null;
  end;
  update storage.objects set name=f.other_path where name=f.owned_path;
  get diagnostics moved=row_count;
  if moved<>0 then raise exception 'Staff could move an immutable attachment'; end if;
  delete from storage.objects where name=f.owned_path;
  get diagnostics moved=row_count;
  if moved<>0 then raise exception 'Staff could delete an immutable attachment'; end if;
end $$;

select set_config('request.jwt.claim.sub',other_staff::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',other_staff,'session_id',peer_session)::text,true) from bill_photo_fixture;
do $$ begin
  if exists(select 1 from storage.objects where name=(select owned_path from bill_photo_fixture)) then raise exception 'Other staff can read the attachment'; end if;
end $$;
select set_config('request.jwt.claim.sub',other_owner::text,true) from bill_photo_fixture;
do $$ begin
  if exists(select 1 from storage.objects where name=(select owned_path from bill_photo_fixture)) then raise exception 'Other shop can read the attachment'; end if;
end $$;
select set_config('request.jwt.claim.sub',owner_id::text,true) from bill_photo_fixture;
do $$ begin
  if not exists(select 1 from storage.objects where name=(select owned_path from bill_photo_fixture)) then raise exception 'Shop owner cannot read attachment'; end if;
end $$;
insert into storage.objects(bucket_id,name) select 'sale-bill-photos',other_path from bill_photo_fixture;
reset role;

update public.profiles set visibility_from=now()+interval '1 day' where id=(select staff_id from bill_photo_fixture);
set local role authenticated;
select set_config('request.jwt.claim.sub',staff_id::text,true),set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'session_id',staff_session)::text,true) from bill_photo_fixture;
do $$ begin
  if exists(select 1 from storage.objects where name=(select owned_path from bill_photo_fixture)) then raise exception 'Staff can read earlier attachments outside access window'; end if;
end $$;
reset role;

set local role anon;
select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claims','{}',true);
do $$ begin
  if exists(select 1 from storage.objects where name=(select owned_path from bill_photo_fixture)) then raise exception 'Anonymous attachment read permitted'; end if;
end $$;
reset role;

do $$
declare
  projected jsonb:=public.project_staff_state('{"settings":{"glassPrices":{"standard":100},"glassStockTemplates":[{"label":"SuperX 280","supplier":"Balaji Chakia","purchasePrice":14.5,"confidentialPrice":30,"sellingPrice":100,"mrp":149}]}}');
begin
  if projected#>'{settings,glassStockTemplates}' is not null or projected#>>'{settings,glassPrices,standard}' is distinct from '100' then
    raise exception 'Staff projection exposes glass templates or dropped standard glass prices';
  end if;
end $$;
