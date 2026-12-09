set local lock_timeout = '3s';
create index if not exists staff_sessions_profile_id_fk_idx on ds_device.staff_sessions(profile_id);
create index if not exists sale_imei_reservations_product_id_fk_idx on ds_recovery.sale_imei_reservations(product_id);
create index if not exists customer_share_links_created_by_fk_idx on public.customer_share_links(created_by);
