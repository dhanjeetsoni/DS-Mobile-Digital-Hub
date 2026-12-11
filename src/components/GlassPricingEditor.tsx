import {useState} from "react";
import {GLASS_QUALITIES,glassPrice,type GlassPrices,type GlassQuality} from "../utils/glassStock";

export function GlassPricingEditor({prices,onSave}:{prices?:GlassPrices;onSave:(prices:GlassPrices)=>void}) {
  const [draft,setDraft]=useState<Record<GlassQuality,string>|null>(null);
  const [error,setError]=useState("");
  const stored={standard:String(glassPrice(prices,"standard")??""),premium:String(glassPrice(prices,"premium")??"")};
  const values=draft??stored;
  const save=()=>{
    const next:GlassPrices={};
    for(const quality of ["standard","premium"] as const){
      if(!values[quality].trim())continue;
      const price=glassPrice({[quality]:Number(values[quality])},quality);
      if(price===null){setError("Enter a positive selling price with up to two decimal places.");return;}
      next[quality]=price;
    }
    onSave(next);setDraft(null);setError("");
  };
  return <section className="card jam-glass-prices">
    <h3>Tempered glass price presets</h3>
    <div className="formgrid">{(["standard","premium"] as const).map(quality=><label className="field" key={quality}>
      {GLASS_QUALITIES[quality]} selling price (₹)<input type="number" min="0.01" step="0.01" inputMode="decimal" value={values[quality]} onChange={e=>{setDraft({...values,[quality]:e.target.value});setError("");}}/>
    </label>)}</div>
    <button className="btn primary sm" type="button" onClick={save} disabled={!draft}>Save glass prices</button>
    {error&&<p className="hint" role="alert">{error}</p>}
  </section>;
}
