import { useRef, useState, type FormEvent } from "react";
import { PackagePlus, Plus } from "lucide-react";
import {
  GLASS_STOCK_CATEGORIES, MAX_BULK_GLASS_MODELS, glassPieces, type GlassStockRow,
} from "../utils/bulkGlassStock";

const priceFields = [
  ["original", "Original price (₹)"],
  ["confidential", "Confidential price (₹)"],
  ["selling", "Selling price (₹)"],
  ["mrp", "MRP (₹)"],
] as const;

const newRow = (id: number, category: GlassStockRow["category"] = GLASS_STOCK_CATEGORIES[0]) => ({
  id, category, name: "", pieces: "", original: "", confidential: "", selling: "", mrp: "",
});

interface BulkGlassStockModalProps {
  onClose: () => void;
  onSave: (rows: GlassStockRow[]) => Promise<void>;
}

export function BulkGlassStockModal({ onClose, onSave }: BulkGlassStockModalProps) {
  const nextId = useRef(2);
  const savingRef = useRef(false);
  const [rows, setRows] = useState([newRow(1)]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const totalPieces = rows.reduce((total, row) => total + glassPieces(row.pieces), 0);

  const update = (id: number, changes: Partial<GlassStockRow>) => {
    setError("");
    setRows(current => current.map(row => row.id === id ? { ...row, ...changes } : row));
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await onSave(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save glass stock. Try again.");
      savingRef.current = false;
      setSaving(false);
    }
  };

  return <div className="overlay show">
    <section className="modal ds-bulk-glass" role="dialog" aria-modal="true" aria-labelledby="bulk-glass-title">
      <div className="modal-head">
        <h3 id="bulk-glass-title">Bulk glass stock</h3>
        <button type="button" aria-label="Close bulk glass stock" data-android-back disabled={saving} onClick={onClose}>×</button>
      </div>
      <form onSubmit={submit} noValidate>
        <p className="hint">Enter prices per piece. Use one row for each glass model.</p>
        {rows.map((row, index) => <fieldset className="jam-glass-row" key={row.id} disabled={saving}>
          <legend>Model {index + 1}</legend>
          <div className="jam-glass-fields">
            <label className="field">Glass type
              <select aria-label="Glass type" value={row.category} onChange={event => update(row.id, { category: event.target.value as GlassStockRow["category"] })}>
                {GLASS_STOCK_CATEGORIES.map(category => <option key={category}>{category}</option>)}
              </select>
            </label>
            <label className="field">Glass model name
              <input value={row.name} maxLength={160} placeholder="e.g. Super X 280" onChange={event => update(row.id, { name: event.target.value })}/>
            </label>
            <label className="field">Pieces
              <input inputMode="numeric" value={row.pieces} onChange={event => update(row.id, { pieces: event.target.value })}/>
            </label>
            {priceFields.map(([key, label]) => <label className="field" key={key}>{label}
              <input inputMode="decimal" value={row[key]} onChange={event => update(row.id, { [key]: event.target.value })}/>
            </label>)}
          </div>
          {rows.length > 1 && <button type="button" className="btn sm" onClick={() => {
            setError("");
            setRows(current => current.filter(item => item.id !== row.id));
          }}>Remove model {index + 1}</button>}
        </fieldset>)}
        <button type="button" className="btn" disabled={saving || rows.length >= MAX_BULK_GLASS_MODELS} onClick={() => {
          const row = newRow(nextId.current++, rows.at(-1)?.category);
          setError("");
          setRows(current => [...current, row]);
        }}><Plus size={16}/> Add another model</button>
        {error && <p className="jam-glass-error" role="alert">{error}</p>}
        <div className="jam-glass-footer">
          <span aria-live="polite">{rows.length} {rows.length === 1 ? "model" : "models"} · {totalPieces.toLocaleString("en-IN")} pieces</span>
          <button type="submit" className="btn g" disabled={saving}>
            <PackagePlus size={16}/> {saving ? "Saving…" : "Add to stock"}
          </button>
        </div>
      </form>
    </section>
  </div>;
}
