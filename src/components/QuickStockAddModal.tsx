import {useEffect,useRef,useState,type ChangeEvent} from "react";
import {Camera,Loader2,Minus,Plus,Sparkles} from "lucide-react";
import {WholesalerField} from "./WholesalerField";
import type {Database,GlassStockTemplate,Product,StockBatch} from "../types";
import {genBarcode,genSku,todayStr,uid} from "../utils/fifoEngine";
import {getPriceSuggestion,processAccessoryOcr,type PriceSuggestion} from "../utils/aiOcr";
import {compressImageForScan,compressImageToDataUrl} from "../utils/imageCompress";
import {uploadProductPhotoOrFallback} from "../services/photoStorage";
import {isCloudConfigured} from "../services/supabaseClient";
import {queueOfflineOperation,upsertProductCatalog} from "../services/repository";
import {LatestDraft,validMoney,validStockQuantity} from "../utils/counterValidation";
import {GLASS_CATEGORY,GLASS_QUALITIES,glassPrice,glassStockName,printedPhoneModels,productKey,type GlassQuality} from "../utils/glassStock";
import {detectBrandFromModel} from "../utils/phoneModelCatalog";

const QTY_SHORTCUTS=[5,10,12,24];
const splitModels=(value:string)=>[...new Set(value.split(/[,;\n]/).map(s=>s.trim()).filter(Boolean))].slice(0,30);

interface QuickStockAddModalProps {
  isOpen:boolean;
  onOpenBillReview?:()=>void;
  onClose:()=>void;
  db:Database;
  storeId?:string;
  onCreated:(product:Product)=>void;
  onSaveTemplates:(templates:GlassStockTemplate[])=>void;
  toast:(msg:string,type?:"green"|"red"|"amber")=>void;
}

export function QuickStockAddModal({isOpen,onClose,onOpenBillReview,db,storeId,onCreated,onSaveTemplates,toast}:QuickStockAddModalProps) {
  const fileInput=useRef<HTMLInputElement>(null);
  const modelInput=useRef<HTMLInputElement>(null);
  const generation=useRef(new LatestDraft());
  const [quality,setQuality]=useState<GlassQuality|"">("");
  const [line,setLine]=useState("");
  const [supplier,setSupplier]=useState("");
  const [repeat,setRepeat]=useState(true);
  const [photo,setPhoto]=useState("");
  const [photoStatus,setPhotoStatus]=useState("");
  const [reading,setReading]=useState(false);
  const [readingResult,setReadingResult]=useState("");
  const [name,setName]=useState("");
  const [brand,setBrand]=useState("");
  const [category,setCategory]=useState("General");
  const [models,setModels]=useState("");
  const [qty,setQty]=useState(1);
  const [selling,setSelling]=useState<number|null>(null);
  const [purchase,setPurchase]=useState<number|null>(null);
  const [confidential,setConfidential]=useState<number|null>(null);
  const [mrp,setMrp]=useState<number|null>(null);
  const [suggestion,setSuggestion]=useState<PriceSuggestion|null>(null);
  const [suggesting,setSuggesting]=useState(false);
  const [sessionCount,setSessionCount]=useState(0);
  const appliedPreset=quality?glassPrice(db.settings.glassPrices,quality):null;
  const price=selling??appliedPreset;
  useEffect(()=>()=>generation.current.cancel(),[]);

  const reset=(keepPrices:boolean)=>{
    generation.current.cancel();
    setPhoto("");setPhotoStatus("");setReading(false);setReadingResult("");
    setName("");setBrand("");setCategory("General");setModels("");setQty(1);
    setSuggestion(null);setSuggesting(false);
    if(keepPrices){setSelling(price);return;}
    setLine("");setSupplier("");setSelling(null);setPurchase(null);setConfidential(null);setMrp(null);
  };

  const handlePhoto=async(e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0];e.target.value="";if(!file)return;
    if(!file.type.startsWith("image/")||file.size>20*1024*1024){toast("Choose an image up to 20 MB.","amber");return;}
    const token=generation.current.begin();
    const current=()=>generation.current.current(token);
    setReading(true);setPhotoStatus("");setReadingResult("");setPhoto("");setSuggestion(null);setSuggesting(false);
    try {
      const localPhoto=await compressImageToDataUrl(file);if(!current())return;
      setPhoto(localPhoto);
      const upload=uploadProductPhotoOrFallback(storeId,uid("qsa"),file).then(({url,uploaded})=>{
        if(current()){setPhoto(url);setPhotoStatus(uploaded?"Photo stored":"Photo ready on this device");}
      }).catch(()=>{if(current())setPhotoStatus("Photo ready on this device");});
      let detectedModels:string[]=[];
      if(quality)try {
        const {readInvoiceImageWords}=await import("../utils/deviceInvoiceImage");
        detectedModels=printedPhoneModels((await readInvoiceImageWords(file)).map(w=>w.text).join(" "));
      }catch{/* An unreadable label can still become a draft. */}
      let detectedName="",detectedBrand="",detectedCategory="General";
      if(current()&&(!quality||!detectedModels.length))try {
        const scanPhoto=await compressImageForScan(file).catch(()=>localPhoto);
        if(!current())return;
        const result=await processAccessoryOcr(scanPhoto);
        detectedName=[result.brand,result.productName].filter(Boolean).join(" — ").slice(0,160);
        detectedBrand=result.brand||"";detectedCategory=result.category||"General";
        detectedModels=splitModels(result.compatibleModels.filter(v=>typeof v==="string").join(","));
      }catch{/* The original and typed details remain available. */}
      if(!current())return;
      setModels(old=>old||detectedModels.join(", "));
      setName(old=>old||detectedName);setBrand(old=>old||detectedBrand);setCategory(detectedCategory);
      setReadingResult(detectedModels.length?"Check the detected phone models.":detectedName?"Check the detected item.":"Model unreadable. Type it or keep the item pending.");
      if(!quality&&detectedName){
        setSuggesting(true);
        void getPriceSuggestion({brand:detectedBrand,productName:detectedName,category:detectedCategory})
          .then(result=>{if(current())setSuggestion(result);}).catch(()=>{})
          .finally(()=>{if(current())setSuggesting(false);});
      }
      await upload;
    }catch(error){
      if(current())toast(error instanceof Error?error.message:"Photo processing failed.","red");
    }finally{if(current())setReading(false);}
  };

  const templates=db.settings.glassStockTemplates??[];
  const templateKey=(entry:GlassStockTemplate)=>JSON.stringify([entry.quality,productKey(entry.label),productKey(entry.supplier||"")]);
  const applyTemplate=(key:string)=>{
    const entry=templates.find(template=>templateKey(template)===key);
    if(!entry)return;
    setQuality(entry.quality);setLine(entry.label);setSupplier(entry.supplier);
    setSelling(entry.sellingPrice);setPurchase(entry.purchasePrice);
    setConfidential(entry.confidentialPrice);setMrp(entry.mrp);setRepeat(true);
  };

  const validPrices=()=>{
    if([price,purchase,confidential,mrp].some(value=>value!==null&&(!validMoney(value)||value>100_000_000))){
      toast("Enter valid prices up to two decimal places.","amber");return false;
    }
    if((confidential&&price&&confidential>price)||(confidential&&purchase&&confidential<purchase)){
      toast("Check the confidential price against the selling and purchase prices.","amber");return false;
    }
    return true;
  };

  const saveTemplate=()=>{
    if(!quality||!line.trim()||!price){toast("Enter a glass line and selling price to save a template.","amber");return;}
    if(!validPrices())return;
    const entry:GlassStockTemplate={label:line.trim(),quality,purchasePrice:purchase,confidentialPrice:confidential,sellingPrice:price,mrp,supplier:supplier.trim()};
    const others=templates.filter(template=>templateKey(template)!==templateKey(entry));
    if(others.length>=80){toast("You can save up to 80 glass templates.","amber");return;}
    onSaveTemplates([...others,entry]);
    toast("Glass prices and wholesaler saved as a template.","green");
  };

  const save=()=>{
    if(reading||(!photo&&!name.trim()&&!models.trim()))return;
    if(!validStockQuantity(qty,1)){toast("Enter a whole stock quantity.","amber");return;}
    if(!validPrices())return;
    const compatibleModels=splitModels(models);
    const itemCategory=quality?GLASS_CATEGORY:category;
    const itemName=quality?glassStockName(compatibleModels[0]??"",quality,line):name.trim()||"Unidentified product";
    const itemBrand=(brand||(quality&&compatibleModels[0]?detectBrandFromModel(compatibleModels[0]):"")).trim().slice(0,100);
    if((!quality||compatibleModels.length>0)&&itemName!=="Unidentified product"&&db.products.some(p=>productKey(p.name)===productKey(itemName)&&productKey(p.brand)===productKey(itemBrand))){
      toast("This item is in the catalog or pending queue. Open it before adding duplicate stock.","amber");return;
    }
    const product:Product={
      id:uid("p"),name:itemName,category:itemCategory,brand:itemBrand,
      sku:genSku(quality||itemCategory==="Curved Glass"?"GLS":itemCategory==="Back Covers"?"CVR":"ACC"),barcode:genBarcode(),
      photo,photos:photo?[photo]:[],purchasePrice:purchase,pendingCost:purchase===null,
      confidentialPrice:confidential||null,sellingPrice:price??0,mrp:mrp||null,stock:qty,minStock:0,
      warrantyEnabled:false,warrantyMonths:0,requireCustomerDetails:false,supplier:supplier.trim(),notes:"",
      compatibleModels,createdAt:new Date().toISOString(),reviewStatus:"pending_review",
    };
    const opening:StockBatch={
      id:uid("batch"),productId:product.id,qty,remainingQty:qty,purchasePrice:purchase??0,
      date:todayStr(),supplier:supplier.trim(),source:"opening-stock",ref:product.id,createdAt:product.createdAt,
    };
    db.products.push(product);(db.stockBatches??=[]).push(opening);
    onCreated(product);
    if(isCloudConfigured&&storeId){
      void upsertProductCatalog(storeId,product)
        .catch(()=>queueOfflineOperation("product","products",{product},crypto.randomUUID()))
        .catch(()=>toast("Draft saved locally. Cloud sync needs a retry.","amber"));
    }
    const keepPrices=Boolean(quality&&repeat);
    setSessionCount(n=>n+1);
    reset(keepPrices);
    if(keepPrices)modelInput.current?.focus({preventScroll:true});
    toast("Item saved in Stock Review Queue.","green");
  };

  if(!isOpen)return null;
  return <div className="overlay show"><section className="modal ds-fast-stock" role="dialog" aria-modal="true" aria-label="Fast Stock Add">
    <div className="modal-head"><h3>Fast Stock Add{sessionCount>0?" · "+sessionCount+" saved":""}</h3><button type="button" aria-label="Close fast stock" onClick={onClose}>×</button></div>
    {onOpenBillReview&&<button type="button" className="btn jam-import-action" onClick={onOpenBillReview}>Import purchase bills</button>}
    {templates.length>0&&<label className="field">Use saved glass template
      <select aria-label="Use saved glass template" value="" disabled={reading} onChange={e=>applyTemplate(e.target.value)}>
        <option value="">Choose a template</option>
        {templates.map(entry=><option key={templateKey(entry)} value={templateKey(entry)}>{entry.label} · {GLASS_QUALITIES[entry.quality]}{entry.supplier?" · "+entry.supplier:""}</option>)}
      </select>
    </label>}
    <label className="field">Item / glass quality<select aria-label="Item / glass quality" value={quality} onChange={e=>{setQuality(e.target.value as GlassQuality|"");
      setSelling(null);setPurchase(null);setMrp(null);setConfidential(null);setSupplier("");setLine("");}} disabled={reading}>
      <option value="">Other accessories</option><option value="standard">Tempered Glass · Standard</option><option value="premium">Tempered Glass · Premium</option>
    </select></label>
    <input ref={fileInput} aria-label="Product photo file" type="file" accept="image/*" capture="environment" hidden onChange={handlePhoto}/>
    {photo&&<img src={photo} alt="Product draft" className="jam-fast-photo"/>}
    <button className="btn" type="button" onClick={()=>fileInput.current?.click()}><Camera size={17}/> {photo?"Retake product photo":"Choose product photo"}</button>
    {reading?<p className="hint" role="status"><Loader2 size={14} className="spin"/> Reading product label…</p>:readingResult&&<p className="hint" role="status">{readingResult}</p>}
    {photoStatus&&<p className="hint">{photoStatus}</p>}
    {!quality&&<label className="field">Product name<input value={name} maxLength={160} onChange={e=>setName(e.target.value)}/></label>}
    {quality&&<label className="field">Glass line<input value={line} maxLength={72} placeholder="e.g. SuperX 280" onChange={e=>setLine(e.target.value)}/></label>}
    <label className="field">Phone models<input ref={modelInput} value={models} maxLength={360}
      placeholder="For example, Samsung Galaxy A54 5G" enterKeyHint="done" onChange={e=>setModels(e.target.value)}
      onKeyDown={e=>{
        if(e.key==="Enter"&&!e.repeat&&!e.nativeEvent.isComposing){
          e.preventDefault();
          save();
        }
      }}/></label>
    <label className="field">Quantity<div className="jam-stock-stepper">
      <button className="btn" aria-label="Decrease stock quantity" type="button" onClick={()=>setQty(n=>Math.max(1,n-1))}><Minus size={14}/></button>
      <input aria-label="Quantity" type="number" min="1" step="1" inputMode="numeric" value={qty||""} onChange={e=>setQty(Number(e.target.value))}/>
      <button className="btn" aria-label="Increase stock quantity" type="button" onClick={()=>setQty(n=>Math.min(2147483647,n+1))}><Plus size={14}/></button>
    </div></label>
    <div className="jam-stock-shortcuts">{QTY_SHORTCUTS.map(q=><button key={q} className="btn sm" type="button" aria-pressed={q===qty} onClick={()=>setQty(q)}>{q}</button>)}</div>
    <label className="field">Selling price (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={price??""} onChange={e=>setSelling(e.target.value===""?0:Number(e.target.value))}/></label>
    {quality&&<p className="hint">{appliedPreset===null?"Set saved glass prices in Stock Review Queue.":`Saved ${GLASS_QUALITIES[quality]} price ₹${appliedPreset}`}</p>}
    {suggesting&&<p className="hint">Checking a selling price suggestion…</p>}
    {suggestion&&<button className="btn sm" type="button" onClick={()=>{setSelling(suggestion.recommendedSellingPrice);if(suggestion.mrp)setMrp(suggestion.mrp);}}><Sparkles size={13}/> Apply suggestion ₹{suggestion.recommendedSellingPrice}</button>}
    <WholesalerField db={db} id="fast-stock-wholesalers" value={supplier} onChange={setSupplier}/>
    <details><summary>Purchase cost, confidential price and MRP</summary>
      <label className="field">Purchase cost (₹)<input type="number" min="0" step="0.01" value={purchase??""} onChange={e=>setPurchase(e.target.value===""?null:Number(e.target.value))}/></label>
      <label className="field">Confidential price (₹)<input type="number" min="0" step="0.01" value={confidential??""} onChange={e=>setConfidential(e.target.value===""?null:Number(e.target.value))}/></label>
      <label className="field">MRP (₹)<input type="number" min="0" step="0.01" value={mrp??""} onChange={e=>setMrp(e.target.value===""?null:Number(e.target.value))}/></label>
    </details>
    {quality&&<div className="jam-stock-shortcuts">
      <label><input type="checkbox" checked={repeat} onChange={e=>setRepeat(e.target.checked)}/> Reuse prices and wholesaler for next model</label>
      <button className="btn sm" type="button" onClick={saveTemplate}>Save glass template</button>
    </div>}
    <div className="modal-actions"><button className="btn" type="button" onClick={onClose}>Done</button>
      <button className="btn primary" type="button" disabled={reading||(!photo&&!name.trim()&&!models.trim())} onClick={save}>Save pending &amp; add next</button></div>
  </section></div>;
}
