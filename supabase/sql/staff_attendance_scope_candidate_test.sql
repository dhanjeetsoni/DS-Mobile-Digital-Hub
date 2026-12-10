-- Run against an isolated staging database after 20261210093000_scope_staff_attendance.sql.
-- Pure synthetic JSON only; never writes store_state.
do $test$
declare
 staff uuid:='11111111-1111-4111-8111-111111111111';other uuid:='22222222-2222-4222-8222-222222222222';
 id text:='att_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 prior jsonb; incoming jsonb; result jsonb;
begin
 prior:=jsonb_build_array(jsonb_build_object('id','legacy-owner','staffName','Owner','date','2026-12-10','verifiedByOwner',true),jsonb_build_object('id','other-record','staffId',other::text,'staffName','Other','verifiedByOwner',true));
 incoming:=jsonb_build_array(jsonb_build_object('id',id,'staffId',staff::text,'staffName','Fake name','date','2026-12-10','inTime','09:00','status','Present','gallaOpeningVerified',0,'verifiedByOwner',true),jsonb_build_object('id','other-record','staffId',other::text,'staffName','Changed'));
 result:=ds_recovery.merge_staff_attendance(prior,incoming,staff,'Actual staff','2026-12-10');
 if jsonb_array_length(result)<>3 or result->0 is distinct from prior->0 or result->1 is distinct from prior->1 or result->2->>'staffName'<>'Actual staff' or result->2->>'verifiedByOwner'<>'false' or result->2->>'gallaOpeningVerified'<>'0' then raise exception 'Identity, retention or zero cash regression';end if;
 incoming:=jsonb_build_array((result->2)||jsonb_build_object('outTime','18:00','status','Handover Completed','gallaClosingHandover',123.45,'verifiedByOwner',true));
 result:=ds_recovery.merge_staff_attendance(result,incoming,staff,'Actual staff','2026-12-10');
 if result->2->>'gallaClosingHandover'<>'123.45' or result->2->>'verifiedByOwner'<>'false' or result->2->>'outTime'<>'18:00' then raise exception 'Close regression';end if;
 if ds_recovery.merge_staff_attendance(result,jsonb_build_array((result->2)||jsonb_build_object('outTime','19:00','gallaClosingHandover',1)),staff,'Actual staff','2026-12-10') is distinct from result then raise exception 'Repeated close modified record';end if;
 if ds_recovery.merge_staff_attendance(result,'[]'::jsonb,staff,'Actual staff','2026-12-10') is distinct from result then raise exception 'Empty snapshot wiped register';end if;
end $test$;

-- A device can close a previously synced shift and open a new one offline.
do $test$
declare
 staff uuid:='11111111-1111-4111-8111-111111111111';
 first_shift jsonb; next_shift jsonb; result jsonb;
begin
 first_shift:=jsonb_build_object('id','att_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','staffId',staff,'date','2026-12-10','inTime','09:00','status','Present','notes','Opening note');
 next_shift:=first_shift||'{"id":"att_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","inTime":"14:00"}';
 result:=ds_recovery.merge_staff_attendance(jsonb_build_array(first_shift),jsonb_build_array(
   next_shift, first_shift||'{"status":"Handover Completed","outTime":"13:00","staffHandoverNote":"First handover","gallaClosingHandover":0}'),
   staff,'Staff','2026-12-10');
 if jsonb_array_length(result)<>2 or result#>>'{0,notes}' is distinct from 'Opening note'
    or result#>>'{0,staffHandoverNote}' is distinct from 'First handover'
    or result#>>'{1,inTime}' is distinct from '14:00' then raise exception 'Offline shift rollover failed';end if;
 if ds_recovery.merge_staff_attendance(result,result,staff,'Staff','2026-12-10') is distinct from result then raise exception 'Repeated snapshot changed shifts';end if;
end $test$;
