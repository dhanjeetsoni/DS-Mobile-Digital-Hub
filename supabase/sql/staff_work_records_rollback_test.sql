-- Run inside BEGIN / ROLLBACK using temporary synthetic users.
DO $test$
DECLARE
  owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); peer_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  staff_session uuid:=gen_random_uuid(); peer_session uuid:=gen_random_uuid(); shop uuid;
  request_id uuid:=gen_random_uuid(); day date:=(now() at time zone 'Asia/Kolkata')::date; pay_month date:=date_trunc('month',day)::date;
  payroll jsonb; result jsonb; id uuid; denied boolean;
BEGIN
  INSERT INTO auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
  SELECT uid,'qa-payroll-'||uid||'@example.invalid','authenticated','authenticated','{}',
    '{"shop_name":"Isolated QA staff work records"}',now(),now()
  FROM unnest(ARRAY[owner_id,staff_id,peer_id,other_id]) uid;
  SELECT store_id INTO STRICT shop FROM public.profiles WHERE public.profiles.id=owner_id;
  UPDATE public.profiles SET store_id=shop,role='staff',staff_name='Counter staff',access_enabled=true,access_mode='no_restriction'
    WHERE public.profiles.id IN (staff_id,peer_id);
  INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES(staff_session,staff_id,now(),now()),(peer_session,peer_id,now(),now());

  PERFORM set_config('request.jwt.claim.sub',staff_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',staff_session)::text,true);
  SET LOCAL ROLE authenticated;
  IF public.submit_staff_leave(request_id,day,day+1,'Demo leave') IS DISTINCT FROM request_id OR
     public.submit_staff_leave(request_id,day,day+1,'Demo leave') IS DISTINCT FROM request_id THEN RAISE EXCEPTION 'Leave replay changed the request'; END IF;
  denied:=false;
  BEGIN PERFORM public.submit_staff_leave(gen_random_uuid(),day+1,day+2,'Overlapping'); EXCEPTION WHEN raise_exception THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Overlapping leave accepted'; END IF;
  denied:=false;
  BEGIN PERFORM public.decide_staff_leave(request_id,'Approved',''); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Staff could approve leave'; END IF;

  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  IF public.decide_staff_leave(request_id,'Approved','Demo verified') IS DISTINCT FROM 'Approved' THEN RAISE EXCEPTION 'Owner decision failed'; END IF;
  payroll:=public.prepare_staff_payroll(staff_id,pay_month,1000,50.25,20.75,'Reviewed in demo',NULL);
  id:=(payroll->>'id')::uuid;
  IF (payroll->>'net')::numeric<>1029.50 OR (payroll->>'revision')::int<>1 THEN RAISE EXCEPTION 'Unexpected payroll draft'; END IF;
  denied:=false;
  BEGIN PERFORM public.prepare_staff_payroll(staff_id,pay_month,1001,50.25,20.75,'Stale update',NULL); EXCEPTION WHEN raise_exception THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Stale payroll draft overwritten'; END IF;

  PERFORM set_config('request.jwt.claim.sub',staff_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',staff_session)::text,true);
  result:=public.read_staff_work_records(pay_month);
  IF jsonb_array_length(result->'payroll')<>0 OR result#>>'{leave,0,status}' IS DISTINCT FROM 'Approved' THEN RAISE EXCEPTION 'Staff projection wrong'; END IF;
  denied:=false;
  BEGIN PERFORM public.record_staff_payroll_payment(id,1,'Cash',''); EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Staff could post payroll'; END IF;

  PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  denied:=false;
  BEGIN PERFORM public.record_staff_payroll_payment(id,1,'UPI',''); EXCEPTION WHEN raise_exception THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Online payment missing evidence'; END IF;
  result:=public.record_staff_payroll_payment(id,1,'UPI','DEMO-ONLY');
  IF result->>'expense_id' IS NULL OR
    public.record_staff_payroll_payment(id,1,'UPI','DEMO-ONLY')->>'expense_id' IS DISTINCT FROM result->>'expense_id'
  THEN RAISE EXCEPTION 'Payroll payment did not deduplicate'; END IF;

  PERFORM set_config('request.jwt.claim.sub',staff_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated','session_id',staff_session)::text,true);
  IF public.read_staff_work_records(pay_month)#>>'{payroll,0,method}' IS DISTINCT FROM 'UPI' THEN RAISE EXCEPTION 'Paid statement unavailable to staff'; END IF;
  PERFORM set_config('request.jwt.claim.sub',peer_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',peer_id,'role','authenticated','session_id',peer_session)::text,true);
  result:=public.read_staff_work_records(pay_month);
  IF jsonb_array_length(result->'payroll')<>0 OR jsonb_array_length(result->'leave')<>0 THEN RAISE EXCEPTION 'Staff can see a peer record'; END IF;
  PERFORM set_config('request.jwt.claim.sub',other_id::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'role','authenticated')::text,true);
  result:=public.read_staff_work_records(pay_month);
  IF jsonb_array_length(result->'payroll')<>0 OR jsonb_array_length(result->'leave')<>0 THEN RAISE EXCEPTION 'Another shop can see staff records'; END IF;
  RESET ROLE;
  UPDATE public.store_state SET state='{"expenses":{"shop":[]}}' WHERE store_id=shop;
  IF (SELECT count(*) FROM public.expenses WHERE store_id=shop AND amount=1029.50 AND method='UPI')<>1
      OR (SELECT (state#>>'{expenses,shop,0,amount}')::numeric FROM public.store_state WHERE store_id=shop)<>1029.50
  THEN RAISE EXCEPTION 'Payroll expense missing, duplicated or lost during a stale snapshot'; END IF;
  denied:=false;
  BEGIN
    DELETE FROM public.expenses WHERE store_id=shop;
    SET CONSTRAINTS public.staff_protect_paid_expense IMMEDIATE;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Preserve the expense attached to paid payroll' THEN RAISE; END IF;
    denied:=true;
  END;
  IF NOT denied THEN RAISE EXCEPTION 'Paid payroll expense can be silently deleted'; END IF;
  IF has_function_privilege('anon','public.read_staff_work_records(date)','execute') OR
     has_table_privilege('authenticated','ds_staff.payroll','select') THEN RAISE EXCEPTION 'Staff records privilege too broad'; END IF;
END $test$;
