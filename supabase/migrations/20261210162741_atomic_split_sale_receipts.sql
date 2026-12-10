-- The allocation belongs to the original bill, including after a correction.
set local lock_timeout='3s';
alter table public.sales add column original_split_receipt jsonb;

create function ds_recovery.guard_original_split_receipt()
returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='UPDATE' and new.original_split_receipt is not distinct from old.original_split_receipt then return new; end if;
 if (tg_op='UPDATE' and old.original_split_receipt is not null)
    or (new.original_split_receipt is not null and current_user in ('anon','authenticated')) then
   raise exception 'Original split allocation is maintained by checkout';
 end if;
 return new;
end $$;
revoke all on function ds_recovery.guard_original_split_receipt() from public,anon,authenticated;
create trigger guard_original_split_receipt before insert or update of original_split_receipt on public.sales
for each row execute function ds_recovery.guard_original_split_receipt();

create function public.atomic_complete_split_sale(
 p_store_id uuid,p_invoice_no text,p_customer_name text,p_customer_phone text,
 p_payment_method text,p_discount numeric,p_tax numeric,p_idempotency_key text,p_items jsonb,
 p_amount_paid numeric,p_due_amount numeric,p_split_payments jsonb,p_whatsapp_consent boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 caller uuid:=auth.uid(); existing public.sales%rowtype; allocation jsonb; amount numeric;
 channel text; receipt jsonb; sale_id uuid; paid numeric:=0; credit numeric;
begin
 if caller is null or public.current_account_allowed() is not true
    or p_store_id is distinct from public.my_store_id() or p_store_id is null then raise exception 'Not authorized';end if;
 if p_payment_method is distinct from 'Split Payment' or nullif(trim(p_idempotency_key),'') is null
    or jsonb_typeof(p_split_payments) is distinct from 'object'
    or p_split_payments - array['cash','upi','card','credit'] <> '{}'::jsonb then raise exception 'Invalid split payment';end if;
 allocation:='{}'::jsonb;
 foreach channel in array array['cash','upi','card','credit'] loop
   if jsonb_typeof(p_split_payments->channel) is distinct from 'number' then raise exception 'Missing split payment channel';end if;
   amount:=(p_split_payments->>channel)::numeric;
   if amount<0 or amount<>round(amount,2) then raise exception 'Invalid split payment amount';end if;
   allocation:=allocation||jsonb_build_object(channel,round(amount,2));
   if channel='credit' then credit:=amount;else paid:=paid+amount;end if;
 end loop;
 if paid is distinct from p_amount_paid or credit is distinct from p_due_amount or
    (credit>0 and nullif(trim(p_customer_phone),'') is null) then raise exception 'Split payments do not reconcile';end if;
 receipt:=jsonb_build_object('amounts',allocation,'requestHash',encode(sha256(convert_to(
   jsonb_build_array(p_invoice_no,p_customer_name,p_customer_phone,p_discount,p_tax,p_items,p_whatsapp_consent)::text,'UTF8')),'hex'));
 perform pg_advisory_xact_lock(hashtextextended('checkout:'||p_store_id::text||':'||p_idempotency_key,0));
 select * into existing from public.sales where store_id=p_store_id and idempotency_key=p_idempotency_key for update;
 if found then
   if existing.created_by is distinct from caller or existing.original_split_receipt is distinct from receipt
      then raise exception 'Conflicting checkout replay';end if;
   return existing.id;
 end if;
 sale_id:=public.atomic_complete_sale_v3(p_store_id,p_invoice_no,p_customer_name,p_customer_phone,p_payment_method,
   p_discount,p_tax,p_idempotency_key,p_items,paid,credit,null,null,p_whatsapp_consent);
 update public.sales set original_split_receipt=receipt where id=sale_id and store_id=p_store_id and created_by=caller
   and invoice_no=p_invoice_no and payment_method=p_payment_method and total=paid+credit
   and amount_paid=paid and due_amount=credit and original_split_receipt is null;
 if not found then raise exception 'Split receipt differs from committed sale';end if;
 return sale_id;
end $$;
revoke all on function public.atomic_complete_split_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb,numeric,numeric,jsonb,boolean) from public,anon;
grant execute on function public.atomic_complete_split_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb,numeric,numeric,jsonb,boolean) to authenticated;

-- Keep the deployed journal's period locks, correction and reversal handling.
-- Cash and electronic receipts replace the clearing line only when the
-- original split still accounts for the current collected amount and credit.
do $patch$
declare src text; anchor text; body text;
begin
 src:=pg_get_functiondef('public.atomic_complete_sale(uuid,text,text,text,text,numeric,numeric,text,jsonb)'::regprocedure);
 anchor:='  select id into v_existing_sale_id from public.sales where store_id = p_store_id and idempotency_key = p_idempotency_key;';
 if strpos(src,anchor)=0 then raise exception 'Unexpected sale idempotency lookup';end if;
 -- All client versions serialize the first lookup, even for a service-only bill.
 src:=overlay(src placing '  perform pg_advisory_xact_lock(hashtextextended(''checkout:''||p_store_id::text||'':''||p_idempotency_key,0));'||chr(10)
              from strpos(src,anchor) for 0);
 execute src;
 src:=pg_get_functiondef('ds_accounting.reconcile_pos(uuid,uuid,uuid)'::regprocedure);
 anchor:='  if v_lines is null then';
 if strpos(src,anchor)=0 or strpos(src,'original_split_receipt')<>0 then raise exception 'Unexpected POS journal definition';end if;
 body:=$insert$
  if s.original_split_receipt is not null and s.payment_method in ('Split Payment','Split Payment (Multi-Mode)') then
   declare
    parts jsonb:=s.original_split_receipt->'amounts';
    cash numeric:=(parts->>'cash')::numeric;
    electronic numeric:=(parts->>'upi')::numeric+(parts->>'card')::numeric;
   begin
    if cash+electronic is distinct from v_paid or (parts->>'credit')::numeric is distinct from v_due then
     return jsonb_build_object('status','review','reason','Review the corrected split allocation');
    end if;
    select coalesce(jsonb_agg(line order by n),'[]'::jsonb) into v_lines
    from jsonb_array_elements(v_lines) with ordinality q(line,n) where line->>'account'<>'Collected payments clearing';
    if electronic>0 then v_lines:=jsonb_build_array(jsonb_build_object('account','Online payment clearing','debit',electronic,'credit',0))||v_lines;end if;
    if cash>0 then v_lines:=jsonb_build_array(jsonb_build_object('account','Cash','debit',cash,'credit',0))||v_lines;end if;
   end;
  end if;
$insert$;
 execute replace(src,anchor,body||anchor);
 src:=pg_get_functiondef('public.ensure_sale_telegram_bill()'::regprocedure);
 anchor:='v_chat:=coalesce(public.owner_bill_chat(s.store_id),'''');';
 if strpos(src,anchor)=0 or strpos(src,'original_split_receipt')<>0 then raise exception 'Unexpected original POS receipt definition';end if;
 execute replace(src,anchor,'if s.original_split_receipt is not null then v_payload:=v_payload||jsonb_build_object(''splitPayments'',s.original_split_receipt->''amounts'');end if;'||chr(10)||anchor);
end $patch$;
