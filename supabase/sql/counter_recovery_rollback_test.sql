-- Run after the counter recovery migration in an isolated transaction.
create temporary table recovery_fixture (
  shop uuid default gen_random_uuid(), other_shop uuid default gen_random_uuid(),
  owner_id uuid default gen_random_uuid(), other_owner uuid default gen_random_uuid(),
  staff_id uuid default gen_random_uuid(), staff_session uuid default gen_random_uuid(),
  sale_id uuid default gen_random_uuid(), claim_id uuid default gen_random_uuid(),
  accessory uuid default gen_random_uuid(), device uuid default gen_random_uuid(),
  queue_id uuid default gen_random_uuid(), photo_id uuid default gen_random_uuid()
);
insert into recovery_fixture default values;
grant select on recovery_fixture to authenticated;

insert into public.profiles(id,store_id,role,access_enabled,access_mode)
select p.id,p.shop,p.role,true,'no_restriction' from recovery_fixture f
cross join lateral (values(f.owner_id,f.shop,'owner'),(f.other_owner,f.other_shop,'owner'),(f.staff_id,f.shop,'staff')) p(id,shop,role);
insert into auth.sessions(id,user_id,created_at,updated_at) select staff_session,staff_id,now(),now() from recovery_fixture;
insert into public.stores(id,name) select shop,'Counter recovery fixture' from recovery_fixture;
insert into public.store_state(store_id,state,version)
select shop,'{"customers":[{"id":"limit-owner","creditLimit":500,"totalDue":100}]}',1 from recovery_fixture;
insert into public.products(id,store_id,brand,model,stock_qty,is_mobile_phone)
select accessory,shop,'Sample','Accessory',0,false from recovery_fixture
union all select device,shop,'Sample','Phone',0,true from recovery_fixture;
insert into public.sales(id,store_id,invoice_no,created_by,created_at,status,amount_paid,due_amount,total,discount,tax,idempotency_key)
select sale_id,shop,'RECOVERY-01',staff_id,now(),'Paid',240,0,240,0,0,'committed-stock-sale' from recovery_fixture;
insert into public.sale_items(id,sale_id,product_id,quantity,unit_price,cost_price)
select gen_random_uuid(),sale_id,accessory,2,50,20 from recovery_fixture
union all select gen_random_uuid(),sale_id,device,1,140,80 from recovery_fixture;
insert into ds_recovery.sale_imei_reservations(store_id,sale_id,product_id,imei)
select shop,sale_id,device,'123456789012345' from recovery_fixture;
insert into public.warranty_claims(id,store_id,sale_id,sale_item_id,product_id,claim_no,created_by)
select f.claim_id,f.shop,f.sale_id,i.id,f.device,'WARRANTY-REVIEW',f.owner_id from recovery_fixture f
join public.sale_items i on i.sale_id=f.sale_id and i.product_id=f.device;
insert into public.sync_queue(id,store_id,operation,operation_type,operation_id,queued_by,status,retry_count,attempts,last_error,payload)
select queue_id,shop,'sale','sale','last-item-conflict',staff_id,'abandoned',1,9,
  'SALE_STOCK_REVIEW: insufficient inventory', '{"invoiceNo":"OFF-01","items":[{"name":"Accessory","qty":1}],"total":50,"amountPaid":20,"dueAmount":30}'::jsonb
from recovery_fixture;

set local role authenticated;
select set_config('request.jwt.claim.sub',staff_id::text,true),
       set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'session_id',staff_session)::text,true)
from recovery_fixture;
do $$
declare f recovery_fixture%rowtype;
begin
  select * into f from recovery_fixture;
  begin
    perform public.review_counter_stock_sale(f.shop,'last-item-conflict',true);
    raise exception 'Staff requeued a stock conflict';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.list_bill_photo_archive(f.shop);
    raise exception 'Staff could export bill photos';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects(bucket_id,name,metadata) values(
      'sale-bill-photos',f.shop||'/'||f.sale_id||'/'||f.claim_id||'/'||f.photo_id||'.jpg','{"size":128}'
    );
    raise exception 'Staff could add management-only claim evidence';
  exception when insufficient_privilege then null;
  end;
end $$;

-- Exercise the trigger with the same database privilege and auth identity
-- combination used by a SECURITY DEFINER staff snapshot save.
reset role;
update public.store_state set state='{"customers":[{"id":"limit-owner","creditLimit":999,"totalDue":150},{"id":"new","creditLimit":1}]}'
where store_id=(select shop from recovery_fixture);
do $$
declare data jsonb;
begin
  select state->'customers' into data from public.store_state where store_id=(select shop from recovery_fixture);
  if data#>>'{0,creditLimit}' is distinct from '500' or data#>>'{0,totalDue}' is distinct from '150'
    or data->1 ? 'creditLimit' then raise exception 'Staff save did not preserve owner-set credit limits';end if;
end $$;
set local role authenticated;

select set_config('request.jwt.claim.sub',owner_id::text,true),
       set_config('request.jwt.claims',jsonb_build_object('sub',owner_id)::text,true)
from recovery_fixture;
do $$
declare f recovery_fixture%rowtype; r jsonb; reviewed jsonb;
begin
  select * into f from recovery_fixture;
  r:=public.review_counter_stock_sale(f.shop,'last-item-conflict');
  if r->>'paid' is distinct from '20' or r->'items'->0->>'name' is distinct from 'Accessory' then
    raise exception 'Conflict lost payment or original item context';
  end if;
  perform public.review_counter_stock_sale(f.shop,'last-item-conflict',true);
  begin
    perform public.review_counter_stock_sale(f.other_shop,'last-item-conflict',true);
    raise exception 'Cross-store stock review succeeded';
  exception when insufficient_privilege then null;
  end;
  r:=public.warranty_claim_followup(f.shop,'WARRANTY-REVIEW',f.sale_id,'{"supplier":"Fixture","replacementRef":"R-15"}');
  if r#>>'{details,replacementRef}' is distinct from 'R-15' then raise exception 'Warranty follow-up missing';end if;
  begin
    perform public.warranty_claim_followup(f.shop,'WARRANTY-REVIEW',f.sale_id,'{"supplier":"stale"}');
    raise exception 'Stale warranty save succeeded';
  exception when raise_exception then
    if sqlerrm not like 'Follow-up changed%' then raise;end if;
  end;
  insert into storage.objects(bucket_id,name,metadata) values(
    'sale-bill-photos',f.shop||'/'||f.sale_id||'/'||f.claim_id||'/'||f.photo_id||'.jpg','{"size":128}'
  );
  r:=public.list_bill_photo_archive(f.shop);
  if r#>>'{objects,0,name}' is distinct from (f.sale_id||'--'||f.claim_id||'--'||f.photo_id||'.jpg') then
    raise exception 'Claim photo archive did not preserve the restore path';
  end if;
  reviewed:=public.read_month_end_source_review(current_date-1,current_date+1);
  if reviewed#>>'{groups,0,kind}' is distinct from 'pos' or reviewed#>>'{groups,0,posted}' is distinct from '0' then
    raise exception 'Month-end source gap not reported';
  end if;
  begin
    perform public.close_reviewed_journal_period(current_date-2,current_date-1,'CLOSE:'||(current_date-1),'{}','Review fixture');
    raise exception 'Stale journal source review accepted';
  exception when raise_exception then
    if sqlerrm not like 'Source or queue totals changed%' then raise;end if;
  end;
  perform public.record_return(f.shop,f.sale_id,'RET-DAMAGED',null,'partial','Defective','Cash',null,
    jsonb_build_array(jsonb_build_object('product_id',f.accessory,'quantity',1,'refund_amount',50,'stock_disposition','damaged')),
    'return-damaged-idem');
  perform public.record_return(f.shop,f.sale_id,'RET-DAMAGED',null,'partial','Defective','Cash',null,
    jsonb_build_array(jsonb_build_object('product_id',f.accessory,'quantity',1,'refund_amount',50,'stock_disposition','damaged')),
    'return-damaged-idem');
  perform public.record_return(f.shop,f.sale_id,'RET-SELLABLE',null,'partial','Changed mind','Cash',null,
    jsonb_build_array(jsonb_build_object('product_id',f.accessory,'quantity',1,'refund_amount',50)),
    'return-sellable-idem');
  perform public.record_return(f.shop,f.sale_id,'RET-OPEN-BOX',null,'partial','Open box','Cash',null,
    jsonb_build_array(jsonb_build_object('product_id',f.device,'quantity',1,'refund_amount',140,
      'stock_disposition','open_box','returned_imei','123456789012345')),
    'return-open-box-idem');
end $$;

reset role;
do $$
declare f recovery_fixture%rowtype;
begin
  select * into f from recovery_fixture;
  if not exists(select 1 from public.sync_queue where id=f.queue_id and status='pending' and attempts=9 and retry_count=0 and queued_by=f.staff_id and payload->>'invoiceNo'='OFF-01') then
    raise exception 'Review changed the queue identity, original payload or lease count';
  end if;
  if (select count(*) from public.returns where store_id=f.shop)<>3 or
     (select sum(refund_amount) from public.returns where store_id=f.shop)<>240 or
     (select count(*) from public.stock_batches where store_id=f.shop)<>1 or
     (select stock_qty from public.products where id=f.accessory)<>1 or
     (select stock_qty from public.products where id=f.device)<>0 or
     exists(select 1 from ds_recovery.sale_imei_reservations where store_id=f.shop and released_at is not null) then
    raise exception 'Refund, retry or quarantine changed sellable stock incorrectly';
  end if;
end $$;
