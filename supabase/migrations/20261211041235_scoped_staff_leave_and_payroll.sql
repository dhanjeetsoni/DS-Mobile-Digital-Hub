CREATE SCHEMA ds_staff;
REVOKE ALL ON SCHEMA ds_staff FROM PUBLIC,anon,authenticated;

CREATE TABLE ds_staff.leave_requests (
  id uuid PRIMARY KEY,
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  staff_name text NOT NULL,
  start_on date NOT NULL,
  end_on date NOT NULL CHECK (end_on>=start_on AND end_on-start_on<31),
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 240),
  status text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Approved','Declined','Withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text
);
CREATE INDEX leave_shop_date ON ds_staff.leave_requests(store_id,start_on,staff_id);
ALTER TABLE ds_staff.leave_requests ENABLE ROW LEVEL SECURITY;

CREATE TABLE ds_staff.payroll (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  staff_name text NOT NULL,
  month date NOT NULL CHECK (extract(day from month)=1),
  base numeric NOT NULL CHECK(base BETWEEN 0 AND 1000000000 AND round(base,2)=base),
  additions numeric NOT NULL CHECK(additions BETWEEN 0 AND 1000000000 AND round(additions,2)=additions),
  deductions numeric NOT NULL CHECK(deductions BETWEEN 0 AND 1000000000 AND round(deductions,2)=deductions),
  net numeric GENERATED ALWAYS AS (base+additions-deductions) STORED CHECK(net BETWEEN 0 AND 1000000000),
  revision integer NOT NULL DEFAULT 1,
  note text,
  prepared_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  paid_by uuid,
  method text CHECK (method IN ('Cash','UPI','Bank Transfer')),
  payment_reference text,
  expense_id uuid UNIQUE,
  UNIQUE(store_id,staff_id,month)
);
CREATE INDEX payroll_shop_month ON ds_staff.payroll(store_id,month);
ALTER TABLE ds_staff.payroll ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ds_staff.leave_requests,ds_staff.payroll FROM PUBLIC,anon,authenticated;

CREATE FUNCTION ds_staff.actor() RETURNS public.profiles
LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE actor public.profiles;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE id=auth.uid();
  IF actor.store_id IS NULL OR NOT public.current_account_allowed() THEN
    RAISE EXCEPTION 'Active shop account required' USING errcode='42501';
  END IF;
  RETURN actor;
END $$;
REVOKE ALL ON FUNCTION ds_staff.actor() FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.read_staff_work_records(p_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE actor public.profiles:=ds_staff.actor(); administrator boolean:=actor.role IN ('owner','manager');
BEGIN
  IF p_month IS NULL OR NOT isfinite(p_month) OR extract(day from p_month)<>1 THEN RAISE EXCEPTION 'Choose a valid month'; END IF;
  RETURN jsonb_build_object(
    'leave',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.start_on,r.created_at)
      FROM ds_staff.leave_requests r WHERE r.store_id=actor.store_id
        AND r.start_on<p_month+interval '1 month' AND r.end_on>=p_month
        AND (administrator OR r.staff_id=actor.id)),'[]'::jsonb),
    'payroll',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.staff_name,p.staff_id)
      FROM ds_staff.payroll p WHERE p.store_id=actor.store_id AND p.month=p_month
        AND (administrator OR (p.staff_id=actor.id AND p.paid_at IS NOT NULL))),'[]'::jsonb)
  );
END $$;

CREATE FUNCTION public.submit_staff_leave(p_id uuid,p_start date,p_end date,p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor public.profiles:=ds_staff.actor(); prev ds_staff.leave_requests%ROWTYPE;
  shop_day date:=(now() at time zone 'Asia/Kolkata')::date; reason_text text:=btrim(p_reason);
BEGIN
  IF actor.role<>'staff' THEN RAISE EXCEPTION 'Staff account required' USING errcode='42501'; END IF;
  IF p_id IS NULL OR p_start IS NULL OR p_end IS NULL OR NOT isfinite(p_start) OR NOT isfinite(p_end)
     OR p_end<p_start OR p_end-p_start>=31 OR reason_text IS NULL OR length(reason_text) NOT BETWEEN 1 AND 240
  THEN RAISE EXCEPTION 'Enter dates for up to 31 days and a reason'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor.store_id::text||':leave:'||actor.id::text,0));
  SELECT * INTO prev FROM ds_staff.leave_requests WHERE store_id=actor.store_id AND staff_id=actor.id AND id=p_id;
  IF FOUND THEN
    IF prev.start_on=p_start AND prev.end_on=p_end AND prev.reason=reason_text THEN RETURN prev.id; END IF;
    RAISE EXCEPTION 'Leave retry differs from the original request';
  END IF;
  IF p_start<shop_day OR p_end>shop_day+366 THEN RAISE EXCEPTION 'Choose a date from today through the next year'; END IF;
  IF EXISTS(SELECT 1 FROM ds_staff.leave_requests r WHERE r.store_id=actor.store_id AND r.staff_id=actor.id
      AND r.status IN ('Pending','Approved') AND r.start_on<=p_end AND r.end_on>=p_start)
  THEN RAISE EXCEPTION 'An approved or pending request overlaps these dates'; END IF;
  INSERT INTO ds_staff.leave_requests(id,store_id,staff_id,staff_name,start_on,end_on,reason)
  VALUES(p_id,actor.store_id,actor.id,coalesce(actor.staff_name,actor.full_name,'Staff'),p_start,p_end,reason_text);
  RETURN p_id;
END $$;

CREATE FUNCTION public.decide_staff_leave(p_id uuid,p_decision text,p_note text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor public.profiles:=ds_staff.actor(); request ds_staff.leave_requests%ROWTYPE; note_text text:=nullif(btrim(p_note),'');
BEGIN
  IF p_decision IS NULL OR p_decision NOT IN ('Approved','Declined','Withdrawn') OR length(note_text)>240
  THEN RAISE EXCEPTION 'Choose an approval, decline or withdrawal'; END IF;
  SELECT * INTO request FROM ds_staff.leave_requests r WHERE r.id=p_id AND r.store_id=actor.store_id
    AND (actor.role IN ('owner','manager') OR r.staff_id=actor.id) FOR UPDATE;
  IF NOT FOUND OR (p_decision='Withdrawn' AND request.staff_id<>actor.id)
    OR (p_decision<>'Withdrawn' AND actor.role NOT IN ('owner','manager'))
  THEN RAISE EXCEPTION 'No access to this leave decision' USING errcode='42501'; END IF;
  IF request.status=p_decision AND request.decision_note IS NOT DISTINCT FROM note_text THEN RETURN request.status; END IF;
  IF request.status<>'Pending' THEN RAISE EXCEPTION 'This leave request is already decided'; END IF;
  UPDATE ds_staff.leave_requests SET status=p_decision,decision_note=note_text,decided_by=actor.id,decided_at=now() WHERE id=p_id;
  RETURN p_decision;
END $$;

CREATE FUNCTION public.prepare_staff_payroll(p_staff uuid,p_month date,p_base numeric,p_additions numeric,p_deductions numeric,
  p_note text,p_expected_revision integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor public.profiles:=ds_staff.actor(); employee public.profiles; payroll ds_staff.payroll%ROWTYPE;
BEGIN
  IF actor.role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'Owner access required' USING errcode='42501'; END IF;
  SELECT * INTO employee FROM public.profiles WHERE id=p_staff AND store_id=actor.store_id AND role='staff';
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a staff account in this shop'; END IF;
  IF p_month IS NULL OR NOT isfinite(p_month) OR extract(day from p_month)<>1
     OR p_month>date_trunc('month',now() at time zone 'Asia/Kolkata')::date
     OR length(btrim(p_note))>240 THEN RAISE EXCEPTION 'Choose a completed or current month and a short note'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(ARRAY[p_base,p_additions,p_deductions]) amount
      WHERE amount IS NULL OR amount NOT BETWEEN 0 AND 1000000000 OR round(amount,2)<>amount)
     OR p_base+p_additions-p_deductions NOT BETWEEN 0 AND 1000000000
  THEN RAISE EXCEPTION 'Enter valid amounts in rupees and paise'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor.store_id::text||':payroll:'||p_staff::text||':'||p_month::text,0));
  SELECT * INTO payroll FROM ds_staff.payroll p WHERE p.store_id=actor.store_id AND p.staff_id=p_staff AND month=p_month FOR UPDATE;
  IF FOUND THEN
    IF payroll.paid_at IS NOT NULL THEN RAISE EXCEPTION 'Paid payroll is locked'; END IF;
    IF payroll.base=p_base AND payroll.additions=p_additions AND payroll.deductions=p_deductions
       AND payroll.note IS NOT DISTINCT FROM nullif(btrim(p_note),'') THEN RETURN to_jsonb(payroll); END IF;
    IF p_expected_revision IS DISTINCT FROM payroll.revision THEN RAISE EXCEPTION 'Payroll changed on another device. Reload the draft.'; END IF;
    UPDATE ds_staff.payroll SET base=p_base,additions=p_additions,deductions=p_deductions,note=nullif(btrim(p_note),''),
      prepared_by=actor.id,updated_at=now(),revision=revision+1 WHERE id=payroll.id RETURNING * INTO payroll;
  ELSE
    IF p_expected_revision IS NOT NULL THEN RAISE EXCEPTION 'Payroll draft changed. Reload the month.'; END IF;
    INSERT INTO ds_staff.payroll(store_id,staff_id,staff_name,month,base,additions,deductions,note,prepared_by)
    VALUES(actor.store_id,p_staff,coalesce(employee.staff_name,employee.full_name,'Staff'),p_month,p_base,p_additions,p_deductions,nullif(btrim(p_note),''),actor.id)
    RETURNING * INTO payroll;
  END IF;
  RETURN to_jsonb(payroll);
END $$;

CREATE FUNCTION public.record_staff_payroll_payment(p_id uuid,p_revision integer,p_method text,p_reference text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor public.profiles:=ds_staff.actor(); payroll ds_staff.payroll%ROWTYPE;
  expense uuid; ref text:=nullif(btrim(p_reference),'');
  description text; category constant text:='Staff Salary / Daily Wages';
BEGIN
  IF actor.role NOT IN ('owner','manager') THEN RAISE EXCEPTION 'Owner access required' USING errcode='42501'; END IF;
  IF p_method IS NULL OR p_method NOT IN ('Cash','UPI','Bank Transfer') OR length(ref)>120 OR (p_method<>'Cash' AND ref IS NULL)
  THEN RAISE EXCEPTION 'Choose a payment method and include the online payment reference'; END IF;
  SELECT * INTO payroll FROM ds_staff.payroll WHERE id=p_id AND store_id=actor.store_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payroll draft not found'; END IF;
  IF payroll.paid_at IS NOT NULL THEN
    IF payroll.method=p_method AND payroll.payment_reference IS NOT DISTINCT FROM ref THEN RETURN to_jsonb(payroll); END IF;
    RAISE EXCEPTION 'Payroll payment is already recorded';
  END IF;
  IF payroll.revision IS DISTINCT FROM p_revision OR payroll.net<=0 THEN
    RAISE EXCEPTION 'Reload the payroll draft and verify the amount to pay';
  END IF;
  description:='Payroll '||to_char(payroll.month,'YYYY-MM')||' - '||payroll.staff_name;
  INSERT INTO public.expenses(store_id,category,description,amount,method,created_by)
    VALUES(actor.store_id,category,description,payroll.net,p_method,actor.id) RETURNING id INTO expense;
  UPDATE ds_staff.payroll SET paid_at=now(),paid_by=actor.id,method=p_method,payment_reference=ref,expense_id=expense,
    updated_at=now(),revision=revision+1 WHERE id=p_id RETURNING * INTO payroll;
  UPDATE public.store_state SET version=version+1,updated_by=actor.id,updated_at=now() WHERE store_id=actor.store_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shop state unavailable. No payroll payment was recorded'; END IF;
  RETURN to_jsonb(payroll);
END $$;

CREATE FUNCTION ds_staff.keep_payroll_expenses() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE payroll_expenses jsonb; expenses jsonb; shop jsonb;
BEGIN
  SELECT jsonb_agg(jsonb_build_object('id',e.id,'date',(e.created_at at time zone 'Asia/Kolkata')::date,
       'category',e.category,'description',e.description,'amount',e.amount,'method',e.method,'payrollId',p.id)
       ORDER BY e.created_at,e.id) INTO payroll_expenses
    FROM ds_staff.payroll p JOIN public.expenses e ON e.id=p.expense_id AND e.store_id=p.store_id
    WHERE p.store_id=NEW.store_id AND p.paid_at IS NOT NULL;
  IF payroll_expenses IS NULL THEN RETURN NEW; END IF;
  expenses:=coalesce(NEW.state->'expenses','{}'::jsonb);
  SELECT coalesce(jsonb_agg(record),'[]'::jsonb) INTO shop
    FROM jsonb_array_elements(coalesce(expenses->'shop','[]'::jsonb)) record
    WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(payroll_expenses) confirmed WHERE confirmed->>'id'=record->>'id');
  NEW.state:=jsonb_set(NEW.state,'{expenses}',jsonb_set(expenses,'{shop}',shop||payroll_expenses));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ds_staff.keep_payroll_expenses() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER staff_payroll_expense_projection BEFORE INSERT OR UPDATE ON public.store_state
FOR EACH ROW EXECUTE FUNCTION ds_staff.keep_payroll_expenses();

CREATE FUNCTION ds_staff.protect_paid_expense() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM ds_staff.payroll p WHERE p.expense_id=OLD.id AND p.store_id=OLD.store_id)
     AND NOT EXISTS(SELECT 1 FROM public.expenses e WHERE e.id=OLD.id AND e.store_id=OLD.store_id
       AND e.amount=OLD.amount AND e.created_at=OLD.created_at AND e.method IS NOT DISTINCT FROM OLD.method
       AND e.category IS NOT DISTINCT FROM OLD.category AND e.description IS NOT DISTINCT FROM OLD.description)
  THEN RAISE EXCEPTION 'Preserve the expense attached to paid payroll'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ds_staff.protect_paid_expense() FROM PUBLIC,anon,authenticated;
CREATE CONSTRAINT TRIGGER staff_protect_paid_expense AFTER UPDATE OR DELETE ON public.expenses
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ds_staff.protect_paid_expense();

REVOKE ALL ON FUNCTION public.read_staff_work_records(date),public.submit_staff_leave(uuid,date,date,text),
  public.decide_staff_leave(uuid,text,text),public.prepare_staff_payroll(uuid,date,numeric,numeric,numeric,text,integer),
  public.record_staff_payroll_payment(uuid,integer,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.read_staff_work_records(date),public.submit_staff_leave(uuid,date,date,text),
  public.decide_staff_leave(uuid,text,text),public.prepare_staff_payroll(uuid,date,numeric,numeric,numeric,text,integer),
  public.record_staff_payroll_payment(uuid,integer,text,text) TO authenticated;
