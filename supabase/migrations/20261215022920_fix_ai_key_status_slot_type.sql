-- generate_series returns integer; the public key-status RPC returns smallint.
create or replace function public.get_gemini_key_status()
returns table (
  slot smallint,
  has_key boolean,
  status text,
  label text,
  provider text,
  cooldown_until timestamptz,
  last_used_at timestamptz,
  usage_count_today integer,
  last_error text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store_id uuid;
  v_role text;
begin
  if not public.current_account_allowed() then
    raise exception 'not authorized: inactive session';
  end if;
  select p.store_id, p.role into v_store_id, v_role from public.profiles p where p.id = auth.uid();
  if v_store_id is null or v_role not in ('owner', 'manager') then
    raise exception 'Only the Owner/Manager can view AI key status.' using errcode = '42501';
  end if;

  return query
  select
    s.slot::smallint,
    (k.api_key is not null) as has_key,
    coalesce(k.status, 'unset') as status,
    k.label,
    coalesce(k.provider, 'gemini') as provider,
    k.cooldown_until,
    k.last_used_at,
    case when k.usage_date = current_date then coalesce(k.usage_count_today, 0) else 0 end as usage_count_today,
    k.last_error
  from generate_series(1, 10) as s(slot)
  left join public.gemini_api_keys k on k.store_id = v_store_id and k.slot = s.slot
  order by s.slot;
end;
$$;
