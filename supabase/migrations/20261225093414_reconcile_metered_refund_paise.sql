-- A second partial return can differ by one paise from rounding that cut
-- alone. The return RPC already checks the cumulative billed amount.
do $migration$
declare definition text; patched text; anchor text;
begin
  select pg_get_functiondef('ds_accounting.reconcile_trade_adjustment(uuid,text,uuid,uuid)'::regprocedure) into definition;
  patched := replace(definition,'v_bad bigint;',
    'v_bad bigint; v_stock_unit text; v_refund_min numeric; v_refund_max numeric;');
  patched := replace(patched,'max(quantity) into v_count,v_price,v_cost,v_qty',
    'max(quantity),max(stock_unit) into v_count,v_price,v_cost,v_qty,v_stock_unit');
  patched := replace(patched,'round(r.quantity*v_price,2) is distinct from v_refund',$sql$
    (case when v_stock_unit='meter' and r.quantity<v_qty
      then v_refund not between floor(r.quantity*v_price*100)/100 and ceil(r.quantity*v_price*100)/100
      else round(r.quantity*v_price,2) is distinct from v_refund end)$sql$);
  if strpos(patched,'v_refund not between')=0 or strpos(patched,'v_qty,v_stock_unit from')=0 then
    raise exception 'Unexpected return journal function source';
  end if;

  anchor := '  if v_count<2 or v_bad>0 or v_price<>v_refund or v_cost<>v_replacement or e.difference_amount is distinct from v_replacement-v_refund then';
  if strpos(patched,anchor)=0 then raise exception 'Unexpected exchange journal source'; end if;
  patched := replace(patched,anchor,$sql$
  select
    sum(case when si.stock_unit='meter' and i.quantity<si.quantity then floor(i.quantity*i.unit_price*100)/100 else round(i.quantity*i.unit_price,2) end),
    sum(case when si.stock_unit='meter' and i.quantity<si.quantity then ceil(i.quantity*i.unit_price*100)/100 else round(i.quantity*i.unit_price,2) end)
  into v_refund_min,v_refund_max
  from public.exchange_items i
  join public.sale_items si on si.sale_id=v_sale and si.product_id=i.product_id
  where i.exchange_id=e.id and i.kind='returned';
  select sum(round(i.quantity*i.unit_price,2)) into v_cost
  from public.exchange_items i where i.exchange_id=e.id and i.kind='replacement';
  if v_count<2 or v_bad>0 or v_refund_min is null or v_refund not between v_refund_min and v_refund_max
    or v_cost is distinct from v_replacement or e.difference_amount is distinct from v_replacement-v_refund then$sql$);
  execute patched;
end
$migration$;
