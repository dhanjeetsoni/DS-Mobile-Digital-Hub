set local lock_timeout = '3s';
-- Both valid, non-unique indexes have identical (store_id, effective_date, id) keys.
-- Keep pos_events_date_idx; do not remove a constraint-backed index.
drop index if exists ds_accounting.posted_events_store_date_id_idx;
