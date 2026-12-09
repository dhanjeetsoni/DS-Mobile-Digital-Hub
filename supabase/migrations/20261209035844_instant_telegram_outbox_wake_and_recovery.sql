set local lock_timeout = '3s';
-- Move the existing worker credential to Vault without emitting or copying it into source.
do $m$
declare j record; secret_value text;
begin
 select jobid,command into strict j from cron.job where jobname='telegram-outbox-worker-sweep';
 if not exists(select 1 from vault.secrets where name='ds_telegram_worker_cron_secret') then
  secret_value := (regexp_match(j.command, '''x-cron-secret''\s*,\s*''([^'']+)'''))[1];
  if secret_value is null or length(secret_value)<16 then raise exception 'Existing worker credential unavailable; configure Vault first'; end if;
  perform vault.create_secret(secret_value,'ds_telegram_worker_cron_secret','Existing Telegram worker cron authentication');
 end if;
end $m$;
create or replace function ds_recovery.wake_telegram_outbox()
returns trigger language plpgsql security definer set search_path='' as $f$
declare secret_value text;
begin
 if not exists(select 1 from new_outbox_rows where status='pending' and next_attempt_at<=now()) then return null; end if;
 select decrypted_secret into secret_value from vault.decrypted_secrets where name='ds_telegram_worker_cron_secret' limit 1;
 if secret_value is not null then
  perform net.http_post(url:='https://vjimgnmbgghtsfafamye.supabase.co/functions/v1/telegram-outbox-worker',headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',secret_value),body:='{"trigger":"committed-outbox"}'::jsonb,timeout_milliseconds:=30000);
 end if;
 return null;
exception when others then
 raise warning 'Telegram worker wake deferred; scheduled recovery will retry';
 return null;
end $f$;
revoke all on function ds_recovery.wake_telegram_outbox() from public,anon,authenticated;
drop trigger if exists telegram_outbox_immediate_wake on public.telegram_outbox;
create trigger telegram_outbox_immediate_wake after insert on public.telegram_outbox
 referencing new table as new_outbox_rows for each statement execute function ds_recovery.wake_telegram_outbox();
do $m$
declare job_id bigint;
begin
 select jobid into strict job_id from cron.job where jobname='telegram-outbox-worker-sweep';
 perform cron.alter_job(job_id,schedule:='15 seconds',command:=$cmd$
 select net.http_post(url:='https://vjimgnmbgghtsfafamye.supabase.co/functions/v1/telegram-outbox-worker',
 headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',v.decrypted_secret),
 body:='{"trigger":"scheduled-recovery"}'::jsonb,timeout_milliseconds:=30000)
 from vault.decrypted_secrets v
 where v.name='ds_telegram_worker_cron_secret'
 and exists(select 1 from public.telegram_outbox o where (o.status='pending' and o.next_attempt_at<=now()) or (o.status='sending' and coalesce(o.claimed_at,o.created_at)<now()-interval '10 minutes'));
 $cmd$);
end $m$;
create index if not exists telegram_outbox_due_pending_idx on public.telegram_outbox(next_attempt_at,created_at) where status='pending';
