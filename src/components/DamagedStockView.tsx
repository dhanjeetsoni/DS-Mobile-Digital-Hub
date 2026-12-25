import {isMeteredStock,stockQuantityStep} from "../utils/stockUnits";
import {useMemo,useRef,useState,type FormEvent} from "react";
import {PackageX,Search} from "lucide-react";
import type {Database,Product,StockDamage} from "../types";
import {searchCatalogProducts} from "../utils/catalogIdentitySearch";
import {inr,round2} from "../utils/indianCurrency";
import {damageUnits,stockDamageRecords,type StockDamageInput} from "../utils/stockDamage";
import {ProductThumb} from "./ProductThumb";

interface Props {
  key?:string;
  db:Database;
  products:Product[];
  initialProductId?:string;
  onRecord:(input:StockDamageInput)=>Promise<StockDamage>;
}

export function DamagedStockView({db,products,initialProductId,onRecord}:Props){
  const initial=products.find(item=>item.id===initialProductId&&item.stock>0);
  const [query,setQuery]=useState(initial?.name??"");
  const [selection,setSelection]=useState<{id:string;stock:number}|null>(initial?{id:initial.id,stock:initial.stock}:null);
  const [quantity,setQuantity]=useState("1");
  const [imei,setImei]=useState("");
  const [reason,setReason]=useState("Damaged / broken");
  const [notes,setNotes]=useState("");
  const [filter,setFilter]=useState("");
  const [limit,setLimit]=useState(30);
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState<{message:string;error:boolean}|null>(null);
  const submission=useRef<{key:string;id:string}|null>(null);
  const inFlight=useRef(false);
  const product=selection?products.find(item=>item.id===selection.id):undefined;
  const units=product?damageUnits(db.products.find(item=>item.id===product.id)??product):[];
  const available=product?.stock??0;
  const amount=Number(quantity);
  const matches=useMemo(()=>{
    if(!query.trim())return [];
    return searchCatalogProducts<Product>(products.filter(item=>item.stock>0),query).slice(0,15);
  },[products,query]);
  const rows=stockDamageRecords(db).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const q=filter.trim().toLocaleLowerCase();
  const history=rows.filter(row=>[row.productName,row.sku,row.reason,row.imei].some(value=>value?.toLocaleLowerCase().includes(q)));
  const countChanged=selection!==null&&selection.stock!==available;
  const limitForSelection=imei?1:Math.max(0,available-units.length);
  const valid=!!product&&!countChanged&&amount>0&&amount<=limitForSelection
    &&Math.abs(round2(amount)-amount)<1e-8&&Boolean(reason.trim());

  async function record(event:FormEvent){
    event.preventDefault();
    if(inFlight.current||!product||!selection||!valid)return;
    const draft={productId:product.id,expectedStock:selection.stock,quantity:amount,imei,reason,notes};
    const key=JSON.stringify(draft);
    if(submission.current?.key!==key)submission.current={key,id:crypto.randomUUID()};
    inFlight.current=true;setBusy(true);setFeedback(null);
    try{
      const entry=await onRecord({...draft,operationId:submission.current.id});
      setFeedback({message:`${entry.productName} · ${-entry.delta} removed · ${inr(entry.costAmount)} loss recorded.`,error:false});
      submission.current=null;setSelection(null);setQuery("");setQuantity("1");setImei("");setNotes("");
    }catch(error){
      setFeedback({message:error instanceof Error?error.message:"Could not confirm this write-off.",error:true});
    }finally{inFlight.current=false;setBusy(false);}
  }

  return <div className="section ds-damage-stock">
    <div className="section-head"><h2><PackageX size={20}/> Damaged Stock</h2><b className="ds-private-value">{inr(history.reduce((sum,row)=>sum+row.costAmount,0))} loss</b></div>
    <form className="card ds-damage-form" onSubmit={record}>
      <label className="field">Find product<input value={query} onChange={e=>{setQuery(e.target.value);setSelection(null);setImei("");}} placeholder="Name, brand, model or SKU" disabled={busy}/></label>
      {!product&&query.trim()&&<div className="ds-damage-results" aria-label="Matching stock">
        {matches.length?matches.map(item=><button type="button" className="btn" key={item.id} disabled={busy} onClick={()=>{
          setSelection({id:item.id,stock:item.stock});setQuery(item.name);setImei("");setQuantity("1");setFeedback(null);
        }}><ProductThumb photo={item.photo} photos={item.photos} name={item.name} size={38} zoom={false}/><span><strong>{item.name}</strong><small>{[item.brand,item.sku].filter(Boolean).join(" · ")}</small></span><b>{item.stock}</b></button>):<p className="hint">No matching sellable stock.</p>}
      </div>}
      {product&&<>
        <p className="hint">{available} sellable · {Math.max(0,available-amount)} after write-off</p>
        {countChanged&&<p role="alert">Stock changed. <button type="button" className="btn sm" onClick={()=>setSelection({id:product.id,stock:available})}>Use current count</button></p>}
        <div className="formgrid">
          {units.length>0&&<label className="field">Damaged device<select value={imei} disabled={busy} onChange={e=>{setImei(e.target.value);setQuantity("1");}}>
            <option value="">Stock without an assigned IMEI</option>
            {units.map(unit=><option key={unit.id} value={unit.imei1}>{unit.imei1}{unit.costPrice!=null?` · ${inr(unit.costPrice)}`:""}</option>)}
          </select></label>}
          <label className="field">{isMeteredStock(product.stockUnit) ? "Damaged length (m)" : "Quantity"}<input type="number" min={stockQuantityStep(product.stockUnit)} max={limitForSelection} step={stockQuantityStep(product.stockUnit)} value={quantity} onChange={e=>setQuantity(e.target.value)} disabled={busy||Boolean(imei)} required/></label>
          <label className="field">Reason<select value={reason} disabled={busy} onChange={e=>setReason(e.target.value)}><option>Damaged / broken</option><option>Defective in stock</option><option>Display damage</option><option>Other damage</option></select></label>
          <label className="field">Notes<input value={notes} maxLength={600} disabled={busy} onChange={e=>setNotes(e.target.value)}/></label>
        </div>
        {units.length>0&&!imei&&limitForSelection===0&&<p className="hint">Select the damaged IMEI to continue.</p>}
        <p className="hint">The write-off uses original purchase lot cost and reduces profit.</p>
        <button type="submit" className="btn danger" disabled={!valid||busy}>{busy?"Recording…":"Mark as damaged"}</button>
      </>}
      {feedback&&<p className={feedback.error?"ds-sync-problem":"hint"} role={feedback.error?"alert":"status"}>{feedback.message}</p>}
    </form>
    <div className="ds-damage-history">
      <div className="section-head"><h3>Damage history</h3><label className="ds-damage-filter"><Search size={16}/><input aria-label="Search damage history" value={filter} onChange={e=>{setFilter(e.target.value);setLimit(30);}} placeholder="Search damage history"/></label></div>
      {!history.length&&<p className="empty">No write-offs found.</p>}
      <ul>{history.slice(0,limit).map(row=><li key={row.id}>
        <div><strong>{row.productName}</strong><small>{row.date} · {row.reason}</small>{row.imei&&<small>IMEI {row.imei}</small>}{row.notes&&<small>{row.notes}</small>}</div>
        <div><strong className="ds-private-value">{inr(row.costAmount)}</strong><small>{-row.delta} removed</small></div>
        <details className="ds-private-value"><summary>Original purchase cost</summary>{row.batchConsumption.map(lot=><p key={lot.batchId}>{lot.qty} × {inr(lot.purchasePrice)}</p>)}</details>
      </li>)}</ul>
      {history.length>limit&&<button type="button" className="btn sm" onClick={()=>setLimit(limit+30)}>Show more</button>}
    </div>
  </div>;
}
