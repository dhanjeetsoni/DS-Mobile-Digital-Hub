-- Include the new business records in encrypted checkpoint exports and restores.
create function ds_counter_inventory.register_tables() returns regclass[]
language sql immutable set search_path='' as $$
 select array[
  'public.counter_party_dates'::regclass,'public.counter_supplier_funds'::regclass,
  'ds_counter_inventory.location_balance'::regclass,'public.counter_stock_transfers'::regclass,
  'public.counter_supplier_returns'::regclass,'public.counter_supplier_resolutions'::regclass,
  'public.counter_price_requests'::regclass,'ds_counter_inventory.count_receipts'::regclass
 ]
$$;

create function ds_counter_inventory.capture_registers(p_store uuid) returns jsonb
language plpgsql set search_path='' as $$
declare relation regclass; rows jsonb; payload jsonb:='[]';
begin
 foreach relation in array ds_counter_inventory.register_tables() loop
  execute format('lock table %s in share row exclusive mode',relation);
  execute format('select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),''[]''::jsonb) from %s r where store_id=$1',relation)
   into rows using p_store;
  payload:=payload||jsonb_build_array(jsonb_build_object('table',relation::text,'rows',rows));
 end loop;
 return payload;
end $$;

create function ds_counter_inventory.register_count(p_data jsonb) returns integer
language plpgsql set search_path='' as $$
declare relation regclass; rows jsonb; count_rows integer:=0;
begin
 if jsonb_typeof(p_data) is distinct from 'array' or jsonb_array_length(p_data)<>cardinality(ds_counter_inventory.register_tables())
  then raise exception 'Counter register backup is invalid';end if;
 foreach relation in array ds_counter_inventory.register_tables() loop
  select r->'rows' into strict rows from jsonb_array_elements(p_data) r where r->>'table'=relation::text;
  if jsonb_typeof(rows) is distinct from 'array' then raise exception 'Counter register missing: %',relation;end if;
  count_rows:=count_rows+jsonb_array_length(rows);
 end loop;
 return count_rows;
end $$;

create function ds_counter_inventory.restore_registers(p_store uuid,p_data jsonb,p_is_reset boolean) returns void
language plpgsql set search_path='' as $$
declare relations regclass[]:=ds_counter_inventory.register_tables(); relation regclass;i integer;outside_scope boolean;rows jsonb;
begin
 if p_data is null and not p_is_reset then
  if ds_counter_inventory.register_count(ds_counter_inventory.capture_registers(p_store))>0 then
   raise exception 'Legacy checkpoint lacks counter registers. Use a checkpoint that includes the new inventory and follow-up records.';
  end if;
  return;
 end if;
 if not p_is_reset then perform ds_counter_inventory.register_count(p_data);end if;
 foreach relation in array relations loop
  execute format('lock table %s in access exclusive mode',relation);
  if not p_is_reset then
   select r->'rows' into strict rows from jsonb_array_elements(p_data) r where r->>'table'=relation::text;
   execute format('select exists(select 1 from jsonb_populate_recordset(null::%s,$1) r where r.store_id is distinct from $2)',relation)
    into outside_scope using rows,p_store;
   if outside_scope then raise exception 'Counter register backup crosses shops';end if;
  end if;
 end loop;
 for i in reverse array_length(relations,1)..1 loop
  execute format('delete from %s where store_id=$1',relations[i]) using p_store;
 end loop;
 if p_is_reset then return;end if;
 foreach relation in array relations loop
  select r->'rows' into strict rows from jsonb_array_elements(p_data) r where r->>'table'=relation::text;
  execute format('insert into %s select * from jsonb_populate_recordset(null::%s,$1)',relation,relation) using rows;
 end loop;
 if exists(
  select 1 from ds_counter_inventory.location_balance b left join public.products p on p.id=b.product_id and p.store_id=b.store_id
  where b.store_id=p_store group by b.product_id,p.id,p.stock_qty having p.id is null or sum(b.qty)>p.stock_qty
 ) then raise exception 'Restored locations do not reconcile with stock';end if;
 -- A previous approval must not become usable again after replay or restore.
 update public.counter_price_requests set status='denied' where store_id=p_store and status in ('pending','approved');
end $$;

revoke all on function ds_counter_inventory.register_tables(),ds_counter_inventory.capture_registers(uuid),
 ds_counter_inventory.register_count(jsonb),ds_counter_inventory.restore_registers(uuid,jsonb,boolean) from public,anon,authenticated;

do $migration$
declare src text; anchor text;
begin
 src:=pg_get_functiondef('ds_recovery.capture_business(uuid,text)'::regprocedure);
 anchor:=' INSERT INTO ds_recovery.business_backups(store_id,label,payload,sha256,counts,format_version)';
 if strpos(src,anchor)=0 then raise exception 'Unexpected checkpoint capture contract';end if;
 execute replace(src,anchor,$capture$
 v_rows:=ds_counter_inventory.capture_registers(p_store_id);
 data:=data||jsonb_build_object('counter_registers',v_rows);
 counts:=counts||jsonb_build_object('counter_registers',jsonb_array_length(v_rows));
$capture$||anchor);

 src:=pg_get_functiondef('ds_recovery.verify_business_backup(uuid)'::regprocedure);
 anchor:=' RETURN jsonb_build_object(''ok'',true,';
 if strpos(src,anchor)=0 then raise exception 'Unexpected checkpoint verification contract';end if;
 execute replace(src,anchor,$verify$
 IF b.payload ? 'counter_registers' THEN
  PERFORM ds_counter_inventory.register_count(b.payload->'counter_registers');
  IF (b.counts->>'counter_registers')::integer IS DISTINCT FROM jsonb_array_length(b.payload->'counter_registers')
  THEN RAISE EXCEPTION 'Counter register backup count mismatch';END IF;
 END IF;
$verify$||anchor);

 src:=pg_get_functiondef('ds_recovery.replace_business(uuid,uuid,text)'::regprocedure);
 anchor:=' UPDATE public.store_state SET state=next_state,version=current_version+1,updated_at=now() WHERE store_id=p_store_id;';
 if strpos(src,anchor)=0 then raise exception 'Unexpected checkpoint restore contract';end if;
 execute replace(src,anchor,$restore$
 PERFORM ds_counter_inventory.restore_registers(p_store_id,data->'counter_registers',p_backup_id IS NULL);
$restore$||anchor);
end $migration$;
