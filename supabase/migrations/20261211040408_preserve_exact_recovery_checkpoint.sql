-- Keep the PostgreSQL JSONB text used to compute the recovery checksum.
-- Parsing that text as an object in JavaScript loses numeric scale and can
-- round large integers before an exported checkpoint reaches the operator.
CREATE FUNCTION public.export_shop_checkpoint_for_recovery() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE checkpoint jsonb; checkpoint_version integer;
BEGIN
  checkpoint:=public.export_shop_checkpoint();
  SELECT b.format_version INTO STRICT checkpoint_version
    FROM ds_recovery.business_backups b
    WHERE b.id=(checkpoint->>'backupId')::uuid AND b.store_id=(checkpoint->>'storeId')::uuid;
  RETURN (checkpoint-'payload')||jsonb_build_object(
    'format','dsmdh-business-v2',
    'formatVersion',checkpoint_version,
    'payloadText',(checkpoint->'payload')::text
  );
END $$;

REVOKE ALL ON FUNCTION public.export_shop_checkpoint_for_recovery() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.export_shop_checkpoint_for_recovery() TO authenticated;
