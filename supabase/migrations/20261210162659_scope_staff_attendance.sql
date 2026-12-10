-- Preserve legacy and other-person records even when an older staff app sends
-- a full stale snapshot. Staff entries are self-reported, never owner verified.
create or replace function ds_recovery.merge_staff_attendance(
 p_old jsonb,p_incoming jsonb,p_staff_id uuid,p_name text,p_today date
) returns jsonb
language plpgsql immutable set search_path='' as $$
declare
 result jsonb:=case when jsonb_typeof(p_old)='array' then p_old else '[]'::jsonb end;
 candidate jsonb; prior jsonb; clean jsonb; entry_id text; entry_day date;
 first_time text; last_time text; cash numeric; handover numeric;
begin
 if p_staff_id is null or p_today is null or nullif(trim(p_name),'') is null then return result; end if;
 if jsonb_typeof(p_incoming) is distinct from 'array' then return result; end if;
 -- Clients prepend shifts. Apply closes first, including a prior open shift
 -- closed offline before a second shift was started on that same device.
 for candidate in
  select x from jsonb_array_elements(p_incoming) with ordinality q(x,ord)
  order by (nullif(x->>'outTime','') is null), ord desc
 loop
  if jsonb_typeof(candidate)<>'object' or candidate->>'staffId' is distinct from p_staff_id::text then continue; end if;
  entry_id:=candidate->>'id';
  if entry_id is null or entry_id !~ '^att_[0-9a-fA-F-]{36}$' then continue; end if;
  begin
   entry_day:=(candidate->>'date')::date;
   if entry_day is null or entry_day::text is distinct from candidate->>'date' or entry_day>p_today then continue; end if;
   first_time:=candidate->>'inTime';last_time:=nullif(candidate->>'outTime','');
   if first_time is null or first_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then continue; end if;
   if last_time is not null and (last_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or last_time<first_time) then continue; end if;
   if (last_time is null and candidate->>'status' is distinct from 'Present')
      or (last_time is not null and candidate->>'status' is distinct from 'Handover Completed') then continue; end if;
   cash:=null;handover:=null;
   if candidate ? 'gallaOpeningVerified' and candidate->'gallaOpeningVerified'<>'null'::jsonb then
    if jsonb_typeof(candidate->'gallaOpeningVerified')<>'number' then continue;end if;
    cash:=(candidate->>'gallaOpeningVerified')::numeric;
    if cash<0 or cash>1000000000 or cash<>round(cash,2) then continue;end if;
   end if;
   if candidate ? 'gallaClosingHandover' and candidate->'gallaClosingHandover'<>'null'::jsonb then
    if jsonb_typeof(candidate->'gallaClosingHandover')<>'number' then continue;end if;
    handover:=(candidate->>'gallaClosingHandover')::numeric;
    if handover<0 or handover>1000000000 or handover<>round(handover,2) or last_time is null then continue;end if;
   end if;
  exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then continue;
  end;
  select x into prior from jsonb_array_elements(result) x where x->>'id'=entry_id limit 1;
  if prior is not null then
   -- Only close the caller's own currently open row. Never rewrite the
   -- original start, ownership, owner notes, void or an existing closing.
   if prior->>'staffId' is distinct from p_staff_id::text or prior->>'voidedAt' is not null
      or nullif(prior->>'outTime','') is not null or prior->>'status' is distinct from 'Present'
      or prior->>'date' is distinct from entry_day::text or prior->>'inTime' is distinct from first_time or last_time is null then continue;end if;
   clean:=prior||jsonb_build_object('outTime',last_time,'status','Handover Completed','verifiedByOwner',false);
   if handover is not null then clean:=clean||jsonb_build_object('gallaClosingHandover',handover);end if;
   if nullif(trim(candidate->>'staffHandoverNote'),'') is not null then
    clean:=clean||jsonb_build_object('staffHandoverNote',left(candidate->>'staffHandoverNote',1000));
   elsif nullif(trim(candidate->>'notes'),'') is not null and candidate->>'notes' is distinct from prior->>'notes' then
    clean:=clean||jsonb_build_object('staffHandoverNote',left(candidate->>'notes',1000));end if;
   select coalesce(jsonb_agg(case when x->>'id'=entry_id and x->>'staffId'=p_staff_id::text then clean else x end order by ord),'[]'::jsonb)
    into result from jsonb_array_elements(result) with ordinality q(x,ord);
   continue;
  end if;
  if exists(select 1 from jsonb_array_elements(result) x where x->>'voidedAt' is null
     and (x->>'staffId'=p_staff_id::text or (x->>'staffId' is null and x->>'staffName'=p_name))
     and ((x->>'status'='Present' and nullif(x->>'outTime','') is null)
          or (x->>'date'=entry_day::text and x->>'status' in ('Leave','Half-Day')))) then continue;end if;
  clean:=jsonb_build_object('id',entry_id,'staffId',p_staff_id::text,'staffName',p_name,
   'date',entry_day::text,'inTime',first_time,'status',case when last_time is null then 'Present' else 'Handover Completed' end,
   'verifiedByOwner',false,'notes',left(coalesce(candidate->>'notes',''),1000));
  if candidate->>'counterRole' in ('Main Counter / Billing','Repair & Service','Accessories Desk','Cyber & Xerox') then
   clean:=clean||jsonb_build_object('counterRole',candidate->>'counterRole');end if;
  if last_time is not null and nullif(trim(candidate->>'staffHandoverNote'),'') is not null then
   clean:=clean||jsonb_build_object('staffHandoverNote',left(candidate->>'staffHandoverNote',1000));end if;
  if cash is not null then clean:=clean||jsonb_build_object('gallaOpeningVerified',cash);end if;
  if last_time is not null then clean:=clean||jsonb_build_object('outTime',last_time);end if;
  if handover is not null then clean:=clean||jsonb_build_object('gallaClosingHandover',handover);end if;
  result:=result||jsonb_build_array(clean);
 end loop;
 return result;
end $$;
revoke all on function ds_recovery.merge_staff_attendance(jsonb,jsonb,uuid,text,date) from public,anon,authenticated;

-- Anchor-checked changes to existing functions; no business data updates.
do $patch$
declare orig text; patched text; needle text;
begin
 select pg_get_functiondef('public.project_staff_state(jsonb)'::regprocedure) into orig;
 needle:='  return ds_recovery.strip_private_costs(v_state);';
 if strpos(orig,'{staffAttendance}')>0 then raise exception 'Attendance contract already changed';end if;
 if strpos(orig,needle)=0 then raise exception 'Staff projection anchor missing';end if;
 patched:=replace(orig,needle,$body$  v_state:=jsonb_set(v_state,'{staffAttendance}',coalesce((select jsonb_agg(x order by ord) from jsonb_array_elements(case when jsonb_typeof(v_state->'staffAttendance')='array' then v_state->'staffAttendance' else '[]'::jsonb end) with ordinality q(x,ord) where x->>'staffId'=auth.uid()::text),'[]'::jsonb),true);
  return ds_recovery.strip_private_costs(v_state);$body$);
 execute patched;
 select pg_get_functiondef('public.save_store_state_for_user(jsonb,bigint)'::regprocedure) into orig;
 needle:='  v_state:=jsonb_set(v_state,''{staffIncentives}'',coalesce(v_current->''staffIncentives'',''[]''::jsonb),true);';
 if strpos(orig,'{staffAttendance}')>0 then raise exception 'Attendance contract already changed';end if;
 if strpos(orig,needle)=0 then raise exception 'Staff save anchor missing';end if;
 patched:=replace(orig,needle,needle||E'\n'||$body$  v_state:=jsonb_set(v_state,'{staffAttendance}',ds_recovery.merge_staff_attendance(v_current->'staffAttendance',v_state->'staffAttendance',auth.uid(),(select coalesce(nullif(trim(staff_name),''),nullif(trim(full_name),''),nullif(trim(staff_login_id),''),id::text) from public.profiles where id=auth.uid() and store_id=v_store and role='staff'),(now() at time zone 'Asia/Kolkata')::date),true);$body$);
 execute patched;
end $patch$;
