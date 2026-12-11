-- Keep the existing private bucket, ownership policy and byte limit.
do $$
begin
 update storage.buckets
 set allowed_mime_types = array_append(allowed_mime_types, 'application/pdf')
 where id = 'purchase-bill-originals' and public is false
   and file_size_limit = 4194304 and allowed_mime_types is not null
   and not ('application/pdf' = any(allowed_mime_types));
 if not exists (select 1 from storage.buckets where id='purchase-bill-originals'
   and public is false and file_size_limit=4194304 and 'application/pdf'=any(allowed_mime_types))
 then raise exception 'Private supplier archive configuration requires review'; end if;
end $$;
