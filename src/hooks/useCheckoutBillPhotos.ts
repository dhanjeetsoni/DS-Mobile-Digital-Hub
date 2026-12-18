import { useEffect, useRef, useState } from "react";
import {
  readCounterBillPhotos, saveCounterBillPhotos, type BillPhotoDraft, type BillPhotoScope,
} from "../services/saleBillPhotos";

export function useCheckoutBillPhotos(scope: BillPhotoScope | null) {
  const [id, setId] = useState(() => crypto.randomUUID());
  const [loaded, setLoaded] = useState<{ key: string; drafts: BillPhotoDraft[] } | null>(null);
  const key = JSON.stringify([scope?.storeId, scope?.profileId, id]);
  const storeId = scope?.storeId;
  const profileId = scope?.profileId;
  const keyRef = useRef(key);
  keyRef.current = key;
  const writes = useRef(Promise.resolve());

  useEffect(() => {
    let active = true;
    const actor = storeId && profileId ? { storeId, profileId } : null;
    readCounterBillPhotos(actor, id).then(drafts => {
      if (active) setLoaded(previous => previous?.key === key ? previous : { key, drafts });
    }).catch(() => {
      if (active) setLoaded(previous => previous?.key === key ? previous : { key, drafts: [] });
    });
    return () => { active = false; };
  }, [id, key, storeId, profileId]);

  const replace = async (drafts: BillPhotoDraft[]) => {
    const save = writes.current.then(() => saveCounterBillPhotos(scope, id, drafts));
    writes.current = save.catch(() => {});
    try { await save; }
    catch { throw Error("Could not save the photo on this device. Try again."); }
    if (keyRef.current === key) setLoaded({ key, drafts });
  };

  const reset = () => {
    void replace([]).catch(() => {});
    setId(crypto.randomUUID());
  };

  return {
    id,
    drafts: loaded?.key === key ? loaded.drafts : [],
    ready: loaded?.key === key,
    replace, reset,
    restore: (draftId?: string) => {
      if (draftId && /^[0-9a-f-]{36}$/i.test(draftId)) setId(draftId);
    },
  };
}
