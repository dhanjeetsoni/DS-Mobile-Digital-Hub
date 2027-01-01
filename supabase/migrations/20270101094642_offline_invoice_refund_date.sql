-- A verified offline refund may be posted after midnight. Preserve its
-- actual business date, bounded by the original receipt and correction
-- window. Never accept a future refund or silently move revenue between days.
do $patch$
declare
  source text;
  anchor text := $old$OR (v_candidate#>>'{cancelRefund,date}') is distinct from ((now() at time zone 'Asia/Kolkata')::date)::text$old$;
  replacement text := $new$OR (CASE
        WHEN coalesce(v_candidate#>>'{cancelRefund,date}','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN true
        ELSE (v_candidate#>>'{cancelRefund,date}')::date > (now() at time zone 'Asia/Kolkata')::date
          OR (v_candidate#>>'{cancelRefund,date}')::date < (now() at time zone 'Asia/Kolkata')::date - days
          OR (v_candidate#>>'{cancelRefund,date}')::date < coalesce(
            (SELECT min(CASE WHEN coalesce(original->>'date','') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                      THEN (original->>'date')::date END)
             FROM jsonb_array_elements(coalesce(v_state.state->'sales','[]'::jsonb)) original
             WHERE original->>'invoiceNo'=v_sale.invoice_no
                OR original->>'syncOperationId'=v_sale.idempotency_key),
            (v_sale.created_at at time zone 'Asia/Kolkata')::date)
      END)$new$;
begin
  source:=pg_get_functiondef('public.commit_invoice_correction(uuid,text,text,text,text,jsonb,bigint,text,numeric,numeric)'::regprocedure);
  if strpos(source,anchor)=0 then raise exception 'Invoice refund date validation anchor missing'; end if;
  execute replace(source,anchor,replacement);
end $patch$;

