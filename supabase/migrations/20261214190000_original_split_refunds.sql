alter table public.returns add column refund_allocation jsonb;
create function ds_counter_inventory.check_refund_channels() returns trigger language plpgsql security definer set search_path='' as $$
declare sale public.sales%rowtype; channel text; part numeric; paid numeric; prior numeric; total numeric:=0; ref text;
begin
 if tg_op='UPDATE' then
  if old.refund_allocation is distinct from new.refund_allocation or
    old.refund_allocation is not null and (old.sale_id,old.store_id,old.refund_amount,old.refund_method) is distinct from
      (new.sale_id,new.store_id,new.refund_amount,new.refund_method) then raise exception 'Original refund allocation is immutable';end if;
  return new;
 end if;
 if new.sale_id is null and new.refund_allocation is null and new.refund_method is distinct from 'Original split payment' then return new;end if;
 select * into sale from public.sales where id=new.sale_id and store_id=new.store_id for update;
 if new.refund_allocation is null then
  if new.refund_method='Original split payment' or exists(select 1 from public.returns where sale_id=new.sale_id and refund_allocation is not null)
  then raise exception 'refund amount requires original channel allocation';end if;
  return new;
 end if;
 if new.refund_method is distinct from 'Original split payment' or sale.original_split_receipt->'amounts' is null or sale.status<>'Paid' or coalesce((sale.original_split_receipt->'amounts'->>'credit')::numeric,0)<>0
 or jsonb_typeof(new.refund_allocation) is distinct from 'object' or exists(select 1 from public.returns where store_id=new.store_id and sale_id=new.sale_id and refund_allocation is null)
 then raise exception 'refund amount requires verified original split and prior refunds';end if;
 foreach channel in array array['cash','upi','card'] loop
  if jsonb_typeof(new.refund_allocation->channel) is distinct from 'number' then raise exception 'invalid refund amount'; end if;
  part:=(new.refund_allocation->>channel)::numeric;
  paid:=(sale.original_split_receipt->'amounts'->>channel)::numeric;
  select coalesce(sum((refund_allocation->>channel)::numeric),0) into prior from public.returns where store_id=new.store_id and sale_id=new.sale_id;
  if part<0 or part<>round(part,2) or paid is null or prior+part>paid then raise exception 'refund amount exceeds original channel'; end if;
  ref:=trim(new.refund_allocation->>(channel||'Ref'));
  if part>0 and channel<>'cash' and coalesce(length(ref),0) not between 1 and 100 then raise exception 'refund amount needs digital reference';end if;
  total:=total+part;
 end loop;
 if total is distinct from new.refund_amount then raise exception 'refund amount does not match channel totals';end if;
 return new;
end $$;
create trigger verify_original_refund before insert or update of refund_allocation,refund_amount,refund_method,sale_id,store_id on public.returns for each row execute function ds_counter_inventory.check_refund_channels();
do $$
declare original text;src text;anchor text;
begin
 original:=pg_get_functiondef('public.record_return(uuid,uuid,text,uuid,text,text,text,text,jsonb,text)'::regprocedure);
 src:=replace(original,'returned_imei,stock_disposition)','returned_imei,stock_disposition,refund_allocation)');
 src:=replace(src,'v_returned_imei,v_disposition);','v_returned_imei,v_disposition,v_item->''refund_allocation'');');
 if src=original or strpos(src,'v_item->''refund_allocation''')=0 or strpos(src,'stock_disposition,refund_allocation)')=0 then raise exception 'Unexpected return posting contract';end if;execute src;
 original:=pg_get_functiondef('ds_accounting.reconcile_trade_adjustment(uuid,text,uuid,uuid)'::regprocedure);
 src:=replace(original,'if v_delta<>0 and v_channel is null then','if v_delta<>0 and v_channel is null and r.refund_allocation is null then');
 anchor:=' if not coalesce(ds_accounting.balanced(v_lines),false) then';
 if src=original or strpos(src,anchor)=0 then raise exception 'Unexpected refund journal contract';end if;
 execute replace(src,anchor,$body$
 if p_kind='return' and r.refund_allocation is not null then
  select coalesce(jsonb_agg(x order by n),'[]') into v_lines from jsonb_array_elements(v_lines) with ordinality a(x,n) where x->>'account' is not null;
  if (r.refund_allocation->>'cash')::numeric>0 then v_lines:=v_lines||jsonb_build_array(jsonb_build_object('account','Cash','debit',0,'credit',(r.refund_allocation->>'cash')::numeric));end if;
  v_cost:=(r.refund_allocation->>'upi')::numeric+(r.refund_allocation->>'card')::numeric;
  if v_cost>0 then v_lines:=v_lines||jsonb_build_array(jsonb_build_object('account','Online payment clearing','debit',0,'credit',v_cost));end if;
 end if;
$body$||anchor);
end $$;
