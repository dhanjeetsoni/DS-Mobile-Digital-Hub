set local lock_timeout='3s';

-- Preserve recorded collections when a previously synced activation is edited.
create function ds_recovery.guard_sim_collections()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 before_rows jsonb;
 after_rows jsonb;
 previous jsonb;
 activation jsonb;
 payment jsonb;
 amount numeric;
begin
 if old.state->'simActivations' is not distinct from new.state->'simActivations' then return new;end if;
 before_rows:=case when jsonb_typeof(old.state->'simActivations')='array' then old.state->'simActivations' else '[]'::jsonb end;
 after_rows:=case when jsonb_typeof(new.state->'simActivations')='array' then new.state->'simActivations' else '[]'::jsonb end;
 if exists (
  select 1 from jsonb_array_elements(before_rows) prior
  where jsonb_typeof(prior->'collection')='object'
  and not exists (select 1 from jsonb_array_elements(after_rows) incoming where incoming->>'id'=prior->>'id'
      and (incoming->'collection',incoming->>'date',incoming->>'actNo') is not distinct from (prior->'collection',prior->>'date',prior->>'actNo'))
 ) then raise exception 'Recorded SIM payments must be retained';end if;
 if exists (
  select 1 from jsonb_array_elements(after_rows) x where x->>'id' is not null
  group by x->>'id' having count(*)>1 and bool_or(jsonb_typeof(x->'collection')='object')
 ) then raise exception 'Duplicate paid SIM activation';end if;
 for activation in select x from jsonb_array_elements(after_rows) x where x ? 'collection' and x->'collection'<>'null'::jsonb loop
  payment:=activation->'collection';
  select x into previous from jsonb_array_elements(before_rows) x where x->>'id'=activation->>'id' limit 1;
  if previous->'collection'=payment then continue;end if;
  if auth.uid() is null or public.my_store_id() is distinct from new.store_id or public.current_account_allowed() is not true then
   raise exception 'Not authorized to record SIM collection';end if;
  if previous is not null then raise exception 'Use an accounting adjustment for an existing activation';end if;
  if activation->>'id' is null or activation->>'id' !~ '^sim_[0-9a-fA-F-]{36}$'
    or jsonb_typeof(payment->'amount') is distinct from 'number'
    or not coalesce(payment->>'method' in ('Cash','UPI','Card','Bank Transfer','Cheque'),false) then
   raise exception 'SIM collection requires an amount and actual payment method';
  end if;
  amount:=(payment->>'amount')::numeric;
  if amount<=0 or amount>1000000000 or amount<>round(amount,2) then raise exception 'Invalid SIM collection amount';end if;
  if coalesce(activation->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
     or (activation->>'date')::date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Invalid SIM collection date';end if;
 end loop;
 return new;
end $$;
revoke all on function ds_recovery.guard_sim_collections() from public,anon,authenticated;
create trigger guard_sim_collections before update of state on public.store_state
for each row execute function ds_recovery.guard_sim_collections();

do $patch$
declare source text; anchor text;
begin
 source:=pg_get_functiondef('public.enqueue_other_service_bills()'::regprocedure);
 anchor:=$old$ elsif k='simActivations' and previous is null and jsonb_typeof(e->'frcAmount')='number' then$old$;
 if position(anchor in source)=0 then raise exception 'SIM plan receipt anchor missing';end if;
 execute replace(source,anchor,$branch$
 elsif k='simActivations' and previous is null and jsonb_typeof(e#>'{collection,amount}')='number' then
  v_amount:=(e#>>'{collection,amount}')::numeric;
  v_key:='sim:'||v_id;
  v_ref:=coalesce(nullif(e->>'actNo',''),'SIM-'||v_id);
  v_kind:='SIM activation payment receipt';
  v_name:=left(coalesce(e->>'operator','SIM')||' '||coalesce(e->>'type','Activation'),180);
  v_payment:=e#>>'{collection,method}';v_date:=e->>'date';
$branch$||anchor);
 source:=pg_get_functiondef('public.read_telegram_coverage()'::regprocedure);
 anchor:=$old$select 'SIM plan record','sim:'$old$;
 if position(anchor in source)=0 then raise exception 'SIM coverage anchor missing';end if;
 source:=replace(source,anchor,$new$select case when jsonb_typeof(x#>'{collection,amount}')='number' then 'SIM payment receipt' else 'SIM plan record' end,'sim:'$new$);
 anchor:=$old$(jsonb_typeof(x->'finalCharge')='number' or jsonb_typeof(x->'estCost')='number')$old$;
 if position(anchor in source)=0 then raise exception 'Repair coverage anchor missing';end if;
 execute replace(source,anchor,$new$jsonb_typeof(x->'finalCharge')='number'$new$);
end $patch$;
