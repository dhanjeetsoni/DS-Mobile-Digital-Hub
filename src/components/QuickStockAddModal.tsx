import {StockBarcodeLookup} from "./StockBarcodeLookup";
import {sameStockBarcode,type BarcodeCatalogProduct} from "../../supabase/functions/_shared/stockBarcode";
import {useEffect,useRef,useState,type ChangeEvent} from "react";
import {Camera,Loader2,Minus,Plus,Sparkles} from "lucide-react";
import {WholesalerField} from "./WholesalerField";
import {StockPhotoMode, StockPhotoWarning} from "./StockPhotoOptions";
import type {Database,GlassStockTemplate,Product,StockBatch} from "../types";
import {genBarcode,genSku,todayStr,uid} from "../utils/fifoEngine";
import {readStockPhoto} from "../utils/stockPhotoOcr";
import {getPriceSuggestion,type PriceSuggestion} from "../utils/aiOcr";
import {compressImageForScan,compressImageToDataUrl} from "../utils/imageCompress";
import {uploadProductPhotoOrFallback} from "../services/photoStorage";
import {isCloudConfigured} from "../services/supabaseClient";
import {saveNewCatalogProduct} from "../services/repository";
import {LatestDraft,validMoney,validStockQuantity} from "../utils/counterValidation";
import {GLASS_CATEGORY,GLASS_QUALITIES,glassPrice,glassStockName,productKey,type GlassQuality} from "../utils/glassStock";
import {detectBrandFromModel} from "../utils/phoneModelCatalog";

const QTY_SHORTCUTS=[5,10,12,24];
const splitModels=(value:string)=>[...new Set(value.split(/[,;\n]/).map(s=>s.trim()).filter(Boolean))].slice(0,30);

interface QuickStockAddModalProps {
  isOpen:boolean;
  onOpenBillReview?:()=>void;
  onOpenBulkGlass?:()=>void;
  onStockInward?:(product:Product)=>void;
  onClose:()=>void;
  db:Database;
  storeId?:string;
  profileId?:string;
  onCreated:(product:Product,openingBatch:StockBatch)=>boolean;
  onSaveTemplates:(templates:GlassStockTemplate[])=>void;
  toast:(msg:string,type?:"green"|"red"|"amber")=>void;
}

export function QuickStockAddModal({isOpen,onClose,onOpenBillReview,onOpenBulkGlass,onStockInward,db,storeId,profileId,onCreated,onSaveTemplates,toast}:QuickStockAddModalProps) {
  const fileInput=useRef<HTMLInputElement>(null);
  const backInput=useRef<HTMLInputElement>(null);
  const readingFlight=useRef(false);
  const savingFlight=useRef(false);
  const [saving,setSaving]=useState(false);
  const generation=useRef(new LatestDraft());
  const [quality,setQuality]=useState<GlassQuality|"">("");
  const [line,setLine]=useState("");
  const [supplier,setSupplier]=useState("");
  const [repeat,setRepeat]=useState(true);
  const [photo,setPhoto]=useState("");
  const [useAi,setUseAi]=useState(true);
  const [backPhoto,setBackPhoto]=useState("");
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
  const [detectedMrp,setDetectedMrp]=useState<number|null>(null);
  const listedMrp=mrp??detectedMrp;
  const [suggestion,setSuggestion]=useState<PriceSuggestion|null>(null);
  const [suggesting,setSuggesting]=useState(false);
  const [sessionCount,setSessionCount]=useState(0);
  const [barcode,setBarcode]=useState("");
  const matchingBarcode=db.products.find(product=>sameStockBarcode(product.barcode,barcode));
  const fillFromBarcode=(product:BarcodeCatalogProduct)=>{
    setName(current=>current.trim()?current:product.name);
    setBrand(current=>current.trim()?current:product.brand);
    if(product.priceInr!==null)setSelling(current=>current??product.priceInr);
    if(product.photos[0])setPhoto(current=>current||product.photos[0]);
    if(product.photos[1])setBackPhoto(current=>current||product.photos[1]);
  };
  const appliedPreset=quality?glassPrice(db.settings.glassPrices,quality):null;
  const price=selling??appliedPreset;
  useEffect(()=>()=>generation.current.cancel(),[]);

  const reset=(keepPrices:boolean)=>{
    generation.current.cancel();
    readingFlight.current=false;
    setPhoto("");setBackPhoto("");setReading(false);setReadingResult("");setBarcode("");
    setName("");setBrand("");setCategory("General");setModels("");setQty(1);setDetectedMrp(null);
    setSuggestion(null);setSuggesting(false);
    if(keepPrices){setSelling(price);return;}
    setLine("");setSupplier("");setSelling(null);setPurchase(null);setConfidential(null);setMrp(null);
  };

  const handlePhoto=async(e:ChangeEvent<HTMLInputElement>, side:"front"|"back")=>{
    const file=e.target.files?.[0];e.target.value="";if(!file||readingFlight.current)return;
    if(!file.type.startsWith("image/")||file.size>20*1024*1024){toast("Choose an image up to 20 MB.","amber");return;}
    const token=generation.current.begin();
    const current=()=>generation.current.current(token);
    const setImage=side==="front"?setPhoto:setBackPhoto;
    readingFlight.current=true;
    setReading(true);setReadingResult("");setSuggesting(false);
    try {
      const localPhoto=await compressImageToDataUrl(file);if(!current())return;
      setImage(localPhoto);
      const upload=uploadProductPhotoOrFallback(storeId,uid("qsa"),file).then(({url,uploaded})=>{
        if(current()&&uploaded)setImage(url);
      }).catch(()=>{});
      if (!useAi) {
        await upload;
        return;
      }
      let detectedModels:string[]=[];
      let detectedName="",detectedBrand="",detectedCategory="General",printedMrp:number|undefined;
      if(current())try {
        const scanPhoto=await compressImageForScan(file).catch(()=>localPhoto);
        if(!current())return;
        const result=await readStockPhoto(scanPhoto,file,Boolean(quality));
        detectedName=result.productName?[result.brand,result.productName].filter(Boolean).join(" — ").slice(0,160):"";
        detectedBrand=result.brand||"";detectedCategory=result.category||"General";
        detectedModels=splitModels(result.compatibleModels.filter(v=>typeof v==="string").join(","));
        printedMrp=result.printedMrp;
      }catch{/* The original and typed details remain available. */}
      if(!current())return;
      const modelsFound=new Set(detectedModels.map(model=>model.toLowerCase()));
      setModels(old=>splitModels([...splitModels(old).filter(model=>!modelsFound.has(model.toLowerCase())),...detectedModels].join(",")).join(", "));
      setName(old=>old||detectedName);setBrand(old=>old||detectedBrand);
      setCategory(old=>old==="General"||old==="Accessories"?detectedCategory:old);
      if(validMoney(printedMrp)&&printedMrp>0)setDetectedMrp(old=>old??printedMrp);
      setReadingResult(detectedModels.length?"Check the detected phone models.":detectedName||printedMrp?"Check the detected item.":"This photo had no readable product details.");
      if(!quality&&detectedName&&!name){
        setSuggesting(true);
        void getPriceSuggestion({brand:detectedBrand,productName:detectedName,category:detectedCategory})
          .then(result=>{if(current())setSuggestion(result);}).catch(()=>{})
          .finally(()=>{if(current())setSuggesting(false);});
      }
      await upload;
    }catch(error){
      if(current())toast(error instanceof Error?error.message:"Photo processing failed.","red");
    }finally{if(current()){readingFlight.current=false;setReading(false);}}
  };

  const templates=db.settings.glassStockTemplates??[];
  const templateKey=(entry:GlassStockTemplate)=>entry.quality+":"+productKey(entry.label);
  const applyTemplate=(key:string)=>{
    const entry=templates.find(template=>templateKey(template)===key);
    if(!entry)return;
    setQuality(entry.quality);setLine(entry.label);setSupplier(entry.supplier);
    setSelling(entry.sellingPrice);setPurchase(entry.purchasePrice);
    setConfidential(entry.confidentialPrice);setMrp(entry.mrp);setRepeat(true);
  };

  const validPrices=()=>{
    if([price,purchase,confidential,listedMrp].some(value=>value!==null&&(!validMoney(value)||value>100_000_000))){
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
    const entry:GlassStockTemplate={label:line.trim(),quality,purchasePrice:purchase,confidentialPrice:confidential,sellingPrice:price,mrp:listedMrp,supplier:supplier.trim()};
    const others=templates.filter(template=>templateKey(template)!==templateKey(entry));
    if(others.length>=80){toast("You can save up to 80 glass templates.","amber");return;}
    onSaveTemplates([...others,entry]);
    toast("Glass prices and wholesaler saved as a template.","green");
  };

  const save=async()=>{
    if(readingFlight.current||matchingBarcode||savingFlight.current)return;
    if(!validStockQuantity(qty,1)){toast("Enter a whole stock quantity.","amber");return;}
    if(!validPrices())return;
    const compatibleModels=splitModels(models);
    if (!photo && !backPhoto && (quality ? !compatibleModels.length : !name.trim())) {
      toast(quality ? "Enter the phone model for this glass." : "Enter the product name.", "amber");
      return;
    }
    const itemCategory=quality?GLASS_CATEGORY:category.trim()||"General";
    const itemName=quality?glassStockName(compatibleModels[0]??"",quality,line):name.trim()||"Unidentified product";
    const itemBrand=(brand||(quality&&compatibleModels[0]?detectBrandFromModel(compatibleModels[0]):"")).trim().slice(0,100);
    if((!quality||compatibleModels.length>0)&&itemName!=="Unidentified product"&&db.products.some(p=>productKey(p.name)===productKey(itemName)&&productKey(p.brand)===productKey(itemBrand))){
      toast("This item is in the catalog or pending queue. Open it before adding duplicate stock.","amber");return;
    }
    const product:Product={
      id:uid("p"),name:itemName,category:itemCategory,brand:itemBrand,
      sku:genSku(quality||itemCategory==="Curved Glass"?"GLS":itemCategory==="Back Covers"?"CVR":"ACC"),barcode:barcode.trim()||genBarcode(),
      photo:photo||backPhoto,photos:[photo,backPhoto].filter(Boolean),purchasePrice:purchase,pendingCost:purchase===null,
      confidentialPrice:confidential||null,sellingPrice:price??0,mrp:listedMrp||null,stock:qty,minStock:0,
      warrantyEnabled:false,warrantyMonths:0,requireCustomerDetails:false,supplier:supplier.trim(),notes:"",
      compatibleModels,createdAt:new Date().toISOString(),reviewStatus:"pending_review",
    };
    const opening:StockBatch={
      id:uid("batch"),productId:product.id,qty,remainingQty:qty,purchasePrice:purchase??0,
      date:todayStr(),supplier:supplier.trim(),source:"opening-stock",ref:product.id,createdAt:product.createdAt,
    };
    savingFlight.current=true;
    setSaving(true);
    try {
      if (isCloudConfigured && storeId) {
        if (!profileId) throw Error("Wait for the shop account to load.");
        await saveNewCatalogProduct(product,{profileId,storeId});
      }
      if (!onCreated(product,opening)) throw Error("Shop account changed. Reopen it to check the saved stock.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not safely save this product.","red");
      return;
    } finally {
      savingFlight.current=false;
      setSaving(false);
    }
    setSessionCount(n=>n+1);reset(Boolean(quality&&repeat));toast("Item saved in Stock Review Queue.","green");
  };

  if(!isOpen)return null;
  return <div className="overlay show"><section className="modal ds-fast-stock" role="dialog" aria-modal="true" aria-label="Fast Stock Add">
    <div className="modal-head"><h3>Fast Stock Add{sessionCount>0?" · "+sessionCount+" saved":""}</h3><button type="button" aria-label="Close fast stock" onClick={onClose}>×</button></div>
    {onOpenBillReview&&<button type="button" className="btn jam-import-action" onClick={onOpenBillReview}>Import purchase bills</button>}
    {onOpenBulkGlass && <button type="button" className="btn" onClick={onOpenBulkGlass}>Bulk glass stock</button>}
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
    <StockBarcodeLookup key={sessionCount} products={db.products} barcode={barcode} onBarcode={setBarcode}
      onCatalog={fillFromBarcode} onStockInward={onStockInward} disabled={reading}/>
    <fieldset className="jam-stock-photos">
      <legend>Product photos</legend>
      <StockPhotoMode useAi={useAi} onChange={setUseAi} disabled={reading} />
      <input ref={fileInput} aria-label="Product photo file" type="file" accept="image/*" capture="environment" hidden onChange={e=>void handlePhoto(e,"front")}/>
      <input ref={backInput} aria-label="Product back photo file" type="file" accept="image/*" capture="environment" hidden onChange={e=>void handlePhoto(e,"back")}/>
      <div className="jam-stock-photo-grid">
        <div>
          {photo&&<img src={photo} alt="Product front" className="jam-fast-photo"/>}
          <button className="btn" type="button" disabled={reading} onClick={()=>fileInput.current?.click()}><Camera size={17}/> {photo?"Retake front photo":"Add front photo"}</button>
        </div>
        <div>
          {backPhoto&&<img src={backPhoto} alt="Product back" className="jam-fast-photo"/>}
          <button className="btn" type="button" disabled={reading} onClick={()=>backInput.current?.click()}><Camera size={17}/> {backPhoto?"Retake back photo":"Add back photo"}</button>
        </div>
      </div>
      {(reading || useAi && readingResult) && <p className="hint" role="status">{reading?<><Loader2 size={14} className="spin"/> {useAi ? "Reading product label…" : "Saving photo…"}</>:readingResult}</p>}
    </fieldset>
    {!quality&&<label className="field">Product name<input value={name} maxLength={160} onChange={e=>setName(e.target.value)}/></label>}
    {!quality && !useAi && <>
      <label className="field">Brand<input value={brand} maxLength={100} onChange={e=>setBrand(e.target.value)}/></label>
      <label className="field">Category<input value={category} maxLength={100} onChange={e=>setCategory(e.target.value)}/></label>
    </>}
    {quality&&<label className="field">Glass line<input value={line} maxLength={72} placeholder="e.g. SuperX 280" onChange={e=>setLine(e.target.value)}/></label>}
    <label className="field">Phone models<input value={models} maxLength={360} placeholder="For example, Samsung Galaxy A54 5G" onChange={e=>setModels(e.target.value)}/></label>
    <label className="field">Quantity<div className="jam-stock-stepper">
      <button className="btn" aria-label="Decrease stock quantity" type="button" onClick={()=>setQty(n=>Math.max(1,n-1))}><Minus size={14}/></button>
      <input aria-label="Quantity" type="number" min="1" step="1" inputMode="numeric" value={qty||""} onChange={e=>setQty(Number(e.target.value))}/>
      <button className="btn" aria-label="Increase stock quantity" type="button" onClick={()=>setQty(n=>Math.min(2147483647,n+1))}><Plus size={14}/></button>
    </div></label>
    <div className="jam-stock-shortcuts">{QTY_SHORTCUTS.map(q=><button key={q} className="btn sm" type="button" aria-pressed={q===qty} onClick={()=>setQty(q)}>{q}</button>)}</div>
    <label className="field">Selling price (₹)<input type="number" min="0" step="0.01" inputMode="decimal" value={price??""} onChange={e=>setSelling(e.target.value===""?0:Number(e.target.value))}/></label>
    {quality&&<p className="hint">{appliedPreset===null?"Set saved glass prices in Stock Review Queue.":`Saved ${GLASS_QUALITIES[quality]} price ₹${appliedPreset}`}</p>}
    {useAi&&suggesting&&<p className="hint">Checking a selling price suggestion…</p>}
    {useAi&&suggestion&&<button className="btn sm" type="button" onClick={()=>{setSelling(suggestion.recommendedSellingPrice);if(suggestion.mrp)setMrp(suggestion.mrp);}}><Sparkles size={13}/> Apply suggestion ₹{suggestion.recommendedSellingPrice}</button>}
    <WholesalerField db={db} id="fast-stock-wholesalers" value={supplier} onChange={setSupplier}/>
    <details><summary>Purchase cost, confidential price and MRP</summary>
      <label className="field">Purchase cost (₹)<input type="number" min="0" step="0.01" value={purchase??""} onChange={e=>setPurchase(e.target.value===""?null:Number(e.target.value))}/></label>
      <label className="field">Confidential price (₹)<input type="number" min="0" step="0.01" value={confidential??""} onChange={e=>setConfidential(e.target.value===""?null:Number(e.target.value))}/></label>
      <label className="field">MRP (₹)<input type="number" min="0" step="0.01" value={listedMrp??""} onChange={e=>setMrp(e.target.value===""?null:Number(e.target.value))}/></label>
    </details>
    {quality&&<div className="jam-stock-shortcuts">
      <label><input type="checkbox" checked={repeat} onChange={e=>setRepeat(e.target.checked)}/> Reuse prices and wholesaler for next model</label>
      <button className="btn sm" type="button" onClick={saveTemplate}>Save glass template</button>
    </div>}
    <StockPhotoWarning front={!!photo} back={!!backPhoto} />
    <div className="modal-actions"><button className="btn" type="button" onClick={onClose}>Done</button>
      <button className="btn primary" type="button" disabled={reading||!!matchingBarcode||saving} onClick={save}>Save pending &amp; add next</button></div>
  </section></div>;
}
