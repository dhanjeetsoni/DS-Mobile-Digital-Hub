import type {Database} from "../types";
import {productKey} from "../utils/glassStock";

export function WholesalerField({db, id, value, onChange}: {
  db: Database;
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const names = new Map<string,string>();
  for (const name of [...db.suppliers.map(s=>s.name), ...db.products.map(p=>p.supplier)]) {
    if (name?.trim()) names.set(productKey(name),name.trim());
  }
  return <label className="field">Wholesaler
    <input list={id} value={value} maxLength={120} placeholder="e.g. Balaji Chakia" onChange={event=>onChange(event.target.value)} />
    <datalist id={id}>{[...names.values()].sort((a,b)=>a.localeCompare(b)).map(name=><option key={name} value={name}/>)}</datalist>
  </label>;
}
