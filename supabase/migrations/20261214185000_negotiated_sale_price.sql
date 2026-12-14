create table public.counter_price_requests(
 id uuid primary key, store_id uuid not null,staff_id uuid not null,product_id uuid not null,
 product_name text not null,qty integer not null check(qty>0),price numeric(15,2) not null check(price>=0 and price<1e12),
 status text not null default 'pending' check(status in ('pending','approved','denied','used')),
 created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '30 minutes',
 decided_by uuid,sale_operation text
);
create index counter_price_requests_scope on public.counter_price_requests(store_id,status,created_at desc);
alter table public.counter_price_requests enable row level security;
create policy counter_price_read on public.counter_price_requests for select to authenticated using(
 public.counter_register_owner(store_id) or (staff_id=auth.uid() and public.current_account_allowed() and store_id=public.my_store_id())
);
revoke all on public.counter_price_requests from public,anon,authenticated;
grant select on public.counter_price_requests to authenticated;

create function public.request_counter_price(p_store uuid,p_local text,p_price numeric,p_qty integer,p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare product public.products%rowtype;previous public.counter_price_requests%rowtype;
begin
 if not public.current_account_allowed() or not exists(select 1 from public.profiles where store_id=p_store and id=auth.uid() and role='staff')
 then raise exception 'Active staff required';end if;
 if p_qty is null or p_qty<=0 or p_price is null or p_price<0 or p_price>=1e12 or p_price<>round(p_price,2) or p_id is null then raise exception 'Check price and quantity';end if;
 select * into strict product from public.products where store_id=p_store and (client_id=p_local or id::text=p_local);
 insert into public.counter_price_requests(id,store_id,staff_id,product_id,product_name,qty,price)
 values(p_id,p_store,auth.uid(),product.id,coalesce(product.model,p_local),p_qty,p_price) on conflict(id) do nothing;
 select * into strict previous from public.counter_price_requests where id=p_id and store_id=p_store and staff_id=auth.uid()
 and product_id=product.id and qty=p_qty and price=p_price;
 return previous.id;
end $$;
create function public.decide_counter_price(p_store uuid,p_request uuid,p_allow boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not ds_counter_inventory.is_owner(p_store) or p_allow is null then raise exception 'Owner required';end if;
 update public.counter_price_requests set status=case when p_allow then 'approved' else 'denied' end,decided_by=auth.uid()
 where store_id=p_store and id=p_request and status='pending' and expires_at>now();
 return found;
end $$;
revoke all on function public.request_counter_price(uuid,text,numeric,integer,uuid),public.decide_counter_price(uuid,uuid,boolean) from public,anon;
grant execute on function public.request_counter_price(uuid,text,numeric,integer,uuid),public.decide_counter_price(uuid,uuid,boolean) to authenticated;
do $migration$
declare original text;anchor text:='IF v_unit_price<v_floor THEN RAISE EXCEPTION ''selling price invalid: owner-approved price required''; END IF;';
begin
 original:=pg_get_functiondef('public.atomic_complete_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb)'::regprocedure);
 if strpos(original,anchor)=0 then raise exception 'Unexpected checkout guard';end if;
 execute replace(original,anchor,$patch$
        IF v_item->>'price_approval' IS NOT NULL THEN
          UPDATE public.counter_price_requests SET status='used',sale_operation=p_idempotency_key
          WHERE id=(v_item->>'price_approval')::uuid AND store_id=p_store_id AND staff_id=auth.uid()
            AND product_id=v_product.id AND price=v_unit_price AND qty=v_qty AND status='approved' AND expires_at>now();
          IF NOT FOUND THEN RAISE EXCEPTION 'selling price invalid: request a new owner approval'; END IF;
          v_floor:=v_unit_price;
        ELSIF v_unit_price<v_floor THEN RAISE EXCEPTION 'selling price invalid: owner-approved price required'; END IF;
 $patch$);
end $migration$;
