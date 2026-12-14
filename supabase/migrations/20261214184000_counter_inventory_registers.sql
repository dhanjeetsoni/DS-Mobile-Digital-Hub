create function ds_counter_inventory.is_owner(shop uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.current_account_allowed() and exists(select 1 from public.profiles where id=auth.uid() and store_id=shop and role='owner')
$$;
-- Access predicates run as caller through explicitly granted public wrapper.
create function public.counter_register_owner(shop uuid) returns boolean
language sql stable security definer set search_path='' as $$select ds_counter_inventory.is_owner(shop)$$;
revoke all on function public.counter_register_owner(uuid) from public,anon;
grant execute on function public.counter_register_owner(uuid) to authenticated;

create table public.counter_party_dates(
 store_id uuid not null, kind text not null check(kind in ('customer','supplier')), party_id text not null,
 promised date, follow_up date not null, notes text not null default '' check(length(notes)<=300),
 primary key(store_id,kind,party_id)
);
alter table public.counter_party_dates enable row level security;
create policy owner_dates on public.counter_party_dates for all to authenticated
 using (public.counter_register_owner(store_id)) with check(public.counter_register_owner(store_id));
revoke all on public.counter_party_dates from public,anon,authenticated;
grant select,insert,update,delete on public.counter_party_dates to authenticated;

create table public.counter_supplier_funds(
 id uuid primary key default gen_random_uuid(),store_id uuid not null,party_id text not null,
 kind text not null check(kind in ('Advance','Credit note')),reference text not null check(length(trim(reference)) between 1 and 100),
 amount numeric(15,2) not null check(amount>0 and amount<1e12),date date not null,applied boolean not null default false
);
create unique index counter_supplier_funds_ref on public.counter_supplier_funds(store_id,party_id,lower(trim(reference)),kind);
alter table public.counter_supplier_funds enable row level security;
create policy owner_funds on public.counter_supplier_funds for all to authenticated
 using(public.counter_register_owner(store_id)) with check(public.counter_register_owner(store_id));
revoke all on public.counter_supplier_funds from public,anon,authenticated;
grant select,insert,update(applied) on public.counter_supplier_funds to authenticated;

create table ds_counter_inventory.location_balance(
 store_id uuid not null,product_id uuid not null,location text not null,qty integer not null check(qty>=0),
 primary key(store_id,product_id,location)
);
create table public.counter_stock_transfers(
 id uuid primary key,store_id uuid not null,product_id uuid not null,local_id text not null,
 from_location text not null,to_location text not null,qty integer not null check(qty>0),
 received_by text not null,recorded_by uuid not null,created_at timestamptz not null default now()
);
alter table public.counter_stock_transfers enable row level security;
create policy owner_reads_transfers on public.counter_stock_transfers for select to authenticated using(public.counter_register_owner(store_id));
revoke all on public.counter_stock_transfers from public,anon,authenticated;
grant select on public.counter_stock_transfers to authenticated;
create index counter_stock_transfers_product on public.counter_stock_transfers(store_id,local_id,created_at desc);

create function public.counter_location_stock(p_store uuid,p_product text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare p public.products%rowtype; other jsonb; held integer;
begin
 if not ds_counter_inventory.is_owner(p_store) then raise exception 'Owner required';end if;
 select * into strict p from public.products where store_id=p_store and (client_id=p_product or id::text=p_product);
 select coalesce(jsonb_object_agg(location,qty),'{}'),coalesce(sum(qty),0) into other,held from ds_counter_inventory.location_balance where store_id=p_store and product_id=p.id;
 return other||jsonb_build_object('Counter',p.stock_qty-held);
end $$;

create function public.transfer_counter_stock(p_store uuid,p_product text,p_from text,p_to text,p_qty integer,p_receiver text,p_operation uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.products%rowtype;prev public.counter_stock_transfers%rowtype;available numeric;
begin
 if not ds_counter_inventory.is_owner(p_store) then raise exception 'Owner required';end if;
 if p_qty is null or p_qty<=0 or p_operation is null or p_from is null or p_to is null or p_from=p_to or
 not(p_from=any(array['Counter','Shelf','Godown','Repair bench'])) or not(p_to=any(array['Counter','Shelf','Godown','Repair bench'])) or
 coalesce(length(trim(p_receiver)),0) not between 1 and 100 then raise exception 'Check locations, receiver and quantity';end if;
 select * into strict p from public.products where store_id=p_store and (client_id=p_product or id::text=p_product) for update;
 select * into prev from public.counter_stock_transfers where id=p_operation;
 if found then
  if (prev.store_id,prev.product_id,prev.from_location,prev.to_location,prev.qty,prev.received_by) is distinct from
    (p_store,p.id,p_from,p_to,p_qty,trim(p_receiver)) then raise exception 'Transfer reference conflict';end if;
  return prev.id;
 end if;
 if p.is_mobile_phone or p.review_status='pending_review' then raise exception 'Only verified non-serialized stock can be transferred here';end if;
 if p_from='Counter' then
  select p.stock_qty-coalesce(sum(qty),0) into available from ds_counter_inventory.location_balance where store_id=p_store and product_id=p.id;
 else
  select qty into available from ds_counter_inventory.location_balance where store_id=p_store and product_id=p.id and location=p_from;
 end if;
 if coalesce(available,0)<p_qty then raise exception 'Insufficient inventory at selected location';end if;
 if p_from<>'Counter' then update ds_counter_inventory.location_balance set qty=qty-p_qty where store_id=p_store and product_id=p.id and location=p_from;end if;
 if p_to<>'Counter' then insert into ds_counter_inventory.location_balance values(p_store,p.id,p_to,p_qty)
 on conflict(store_id,product_id,location) do update set qty=ds_counter_inventory.location_balance.qty+excluded.qty;end if;
 insert into public.counter_stock_transfers values(p_operation,p_store,p.id,p_product,p_from,p_to,p_qty,trim(p_receiver),auth.uid(),now());
 return p_operation;
end $$;
create function ds_counter_inventory.guard_locations() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from ds_counter_inventory.location_balance where store_id=old.store_id and product_id=old.id group by product_id having sum(qty)>new.stock_qty)
 then raise exception 'insufficient inventory at Counter: transfer stock back from storage first';end if;
 return new;
end $$;
create trigger counter_location_stock_guard before update of stock_qty on public.products for each row
 when(new.stock_qty<old.stock_qty) execute function ds_counter_inventory.guard_locations();
revoke all on function public.counter_location_stock(uuid,text),public.transfer_counter_stock(uuid,text,text,text,integer,text,uuid) from public,anon;
grant execute on function public.counter_location_stock(uuid,text),public.transfer_counter_stock(uuid,text,text,text,integer,text,uuid) to authenticated;
