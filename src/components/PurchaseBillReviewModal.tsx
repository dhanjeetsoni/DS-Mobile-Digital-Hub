import {purchaseFileTypes} from "../../supabase/functions/ai-gateway/purchase-document";
import React,{useEffect,useMemo,useRef,useState} from "react";
import {todayStr} from "../utils/fifoEngine";
import type {Product,Database} from "../types";
import {supabase} from "../services/supabaseClient";
import {readPurchaseInvoiceDraft} from "../utils/readPurchaseInvoiceDraft";
import type {PhotoBox} from "../utils/purchaseInvoiceDraft";
import {inr} from "../utils/indianCurrency";
import {archiveOriginalBill,loadOriginalBill,removeDraftOriginalBill} from "../utils/purchaseBillArchive";
import {BILL_PAYMENTS,blankLine,emptyReview,invoiceLineMissingFields,matchPurchaseCatalog,reconcilePrintedCosts,reviewFromOcr,reviewTotal,purchasePreflight,readBillOriginal,readInvoiceImage,cropProductImage,isSafeProductPhoto,serializedCategory,type BillReviewLine,type BillReviewPayload,type BillReviewRecord,type BillReviewSummary,type BillPayment} from "../utils/purchaseBillReview";
import {GLASS_CATEGORY,GLASS_QUALITIES,glassPrice,importedGlassName,type GlassPrices} from "../utils/glassStock";
const errText=(e:unknown)=>String((e as {message?:string})?.message||"Operation failed. Reopen the draft before retrying.");
async function rpc<T>(name:string,args:Record<string,unknown>={}):Promise<T>{const {data,error}=await supabase.rpc(name,args);if(error)throw error;if(data===null||data===undefined)throw Error("Empty server response.");return data as T;}
const num=(s:string)=>s===""?null:Number(s);
function record(value:BillReviewRecord){if(!value?.id||!Number.isInteger(value.revision)||!value.payload||!Array.isArray(value.payload.lines)||!["needs_verification","posted"].includes(value.status))throw Error("Invalid draft response");return value;}
function ExistingPicker({products,line,onSelect}:{products:Product[];line:BillReviewLine;onSelect:(p:Product|null)=>void}){
 const [query,setQuery]=useState("");const matches=useMemo(()=>{const q=(query||line.name).trim().toLowerCase();if(!q)return [];const out:Product[]=[];for(const p of products){if(p.reviewStatus==="pending_review"||p.isMobilePhone||serializedCategory(p.category))continue;if(p.id===line.existingId||[p.name,p.brand,p.sku,p.barcode].filter(Boolean).join(" ").toLowerCase().includes(q)){out.push(p);if(out.length>=10)break;}}const current=products.find(p=>p.id===line.existingId);if(current&&!out.some(p=>p.id===current.id))out.unshift(current);return out;},[products,query,line.name,line.existingId]);
 return <div className="jam-field-pair"><label className="field">Search existing product<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name / SKU / barcode"/></label><label className="field">Stock destination<select aria-label="Stock destination" value={line.existingId} onChange={e=>onSelect(products.find(p=>p.id===e.target.value)||null)}><option value="">Create new product (verify duplicate)</option>{matches.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku} · {inr(p.sellingPrice)}</option>)}</select></label></div>;
}
export function PurchaseBillReviewModal({connected,storeId,products,purchases,glassPrices,onClose,onPosted}:{key?:string;connected:boolean;storeId:string;products:Product[];purchases:Database["purchases"];glassPrices?:GlassPrices;onClose:()=>void;onPosted:()=>Promise<boolean>}){
 const [rows,setRows]=useState<BillReviewSummary[]>([]),[current,setCurrent]=useState<BillReviewRecord|null>(null),[payload,setPayload]=useState<BillReviewPayload|null>(null),[dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[consent,setConsent]=useState(false),[source,setSource]=useState(""),[page,setPage]=useState(0),[cropLine,setCropLine]=useState<string|null>(null),[firstPoint,setFirstPoint]=useState<{x:number;y:number}|null>(null);
 const flight=useRef(false),active=useRef(true),sourceFile=useRef<File|null>(null),unarchived=useRef(new Map<string,File>());
 const [batchErrors,setBatchErrors]=useState<string[]>([]);
 const [missingOnly,setMissingOnly]=useState(false);
 const [archiveStatus,setArchiveStatus]=useState<"none"|"saved"|"local">("none");
 const load=async()=>{const list=await rpc<BillReviewSummary[]>("list_purchase_bill_reviews");if(!Array.isArray(list))throw Error("Invalid queue response");if(active.current)setRows(list);};
 useEffect(()=>{active.current=true;if(connected)void load().catch(e=>{if(active.current)setMessage(errText(e));});return()=>{active.current=false;};},[connected]);
 const run=async(fn:()=>Promise<void>)=>{if(flight.current)return;flight.current=true;setBusy(true);setMessage("");try{await fn();}catch(e){if(active.current)setMessage(errText(e));}finally{flight.current=false;if(active.current)setBusy(false);}};
 const change=(patch:Partial<BillReviewPayload>)=>{setPayload(p=>p?{...p,reviewed:false,...patch}:p);setDirty(true);};
 const lineChange=(id:string,patch:Partial<BillReviewLine>)=>{setPayload(p=>p?{...p,reviewed:false,lines:p.lines.map(l=>l.id===id?{...l,verified:false,...patch}:l)}:p);setDirty(true);};
 const allowedToLeave=()=>!dirty||window.confirm("Discard unsaved edits? The last saved review draft remains in the cloud.");
 const close=()=>{if(!flight.current&&allowedToLeave())onClose();};
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!flight.current){e.stopPropagation();close();}};window.addEventListener("keydown",key,true);return()=>window.removeEventListener("keydown",key,true);});
 const setRecord=(d:BillReviewRecord)=>{const v=record(d);setCurrent(v);setPayload(v.payload);setDirty(false);setPage(0);setMissingOnly(false);setCropLine(null);setFirstPoint(null);};
 const restoreOriginal=async(d:BillReviewRecord)=>{
  try{const original=await loadOriginalBill(storeId,d);if(active.current){setSource(original.data);sourceFile.current=null;unarchived.current.delete(d.hash);setArchiveStatus("saved");}}
  catch(e){if(active.current){const local=unarchived.current.get(d.hash);if(local){const original=await readBillOriginal(local);if(active.current){setSource(original.data);sourceFile.current=local;setArchiveStatus("local");}}else{setArchiveStatus("none");setMessage(errText(e));}}}
 };
 const open=(id:string)=>{if(!allowedToLeave())return;void run(async()=>{const d=record(await rpc<BillReviewRecord>("get_purchase_bill_review",{p_id:id}));if(!active.current)return;setSource("");sourceFile.current=null;setArchiveStatus("none");setRecord(d);await restoreOriginal(d);});};
 const persistOriginal=async(d:BillReviewRecord,file:File)=>{try{await archiveOriginalBill(storeId,d,file);if(active.current){unarchived.current.delete(d.hash);setArchiveStatus("saved");sourceFile.current=null;}return true;}catch{if(active.current){unarchived.current.set(d.hash,file);setArchiveStatus("local");sourceFile.current=file;}return false;}};
 const buildScannedReview=async(result:Parameters<typeof reviewFromOcr>[0],data:string,mime:string)=>{
  const draft=reviewFromOcr(result,()=>crypto.randomUUID());
  for(const [index,line] of result.lines.entries()){
   if(line.photoBox&&mime!=="application/pdf")try{draft.lines[index].photo=await cropProductImage(data,line.photoBox);}catch{/* Keep unreadable photos in review. */}
  }
  return draft;
 };
 const prepareDraft=(draft:BillReviewPayload)=>{
  const costs=reconcilePrintedCosts(draft);
  const lines=draft.lines.map((line,index)=>({...line,landedCost:line.landedCost??costs?.[index]??null,photoRequired:true}));
  return {...draft,lines:matchPurchaseCatalog(lines,products)};
 };
 const canRescan=Boolean(current?.status==="needs_verification"&&payload&&!dirty&&payload.lines.every(line=>!line.name.trim()&&!line.verified&&!line.photo));
 const rescan=(mode:"cloud"|"device")=>void run(async()=>{
  if(!current||!payload||!canRescan||mode==="cloud"&&!consent)return;
  const file=sourceFile.current??(await loadOriginalBill(storeId,current)).file;
  const original=await readBillOriginal(file);
  const {draft,source:method}=await readPurchaseInvoiceDraft(file,original,mode);
  if(!draft.lines.length)throw Error("No item rows could be read. Your saved draft is still available.");
  const scanned=await buildScannedReview(draft,original.data,original.mime);
  const updated=prepareDraft({...scanned,supplier:payload.supplier||scanned.supplier,invoiceRef:payload.invoiceRef||scanned.invoiceRef,invoiceDate:payload.invoiceDate||scanned.invoiceDate,billTotal:payload.billTotal??scanned.billTotal,payment:payload.payment});
  const saved=record(await rpc<BillReviewRecord>("save_purchase_bill_review",{p_id:current.id,p_expected_revision:current.revision,p_hash:current.hash,p_payload:updated}));
  if(active.current){setRecord(saved);await load();setMessage(`${scanned.lines.length} item rows read ${method==="cloud"?"with AI":"on this device"}. Review the original before posting.`);}
 });
 const scan=(files:File[],mode:"cloud"|"device"|"manual"="cloud")=>{
  if(!files.length||(mode==="cloud"&&!consent)||!allowedToLeave())return;
  void run(async()=>{
   setBatchErrors([]);
   let imported=0,archived=0,alreadyPosted=0,lastMessage="";
   const errors:string[]=[];
   const seen=new Set<string>();
   for(const [index,file] of files.entries()){
    if(!active.current)return;
    setMessage(`Reading bill ${index+1} of ${files.length}…`);
    try{
     const original=await readBillOriginal(file);
     const {hash,data,mime}=original;
     if(seen.has(hash))continue;
     let draft=emptyReview(),ocrMessage=mode==="manual"?"Manual review draft saved.":"";
     if(mode!=="manual")try{
      const {draft:result,source:method}=await readPurchaseInvoiceDraft(file,original,mode);
      draft=await buildScannedReview(result,data,mime);
      ocrMessage=method==="device"?`${mime==="application/pdf"?"PDF":"Bill photo"} read on this device · ${result.lines.length} item${result.lines.length===1?"":"s"} found. Check the original and fill any missing fields before posting.`:"";
     }catch(error){ocrMessage="OCR unavailable. A manual review draft was saved. "+errText(error);}
     if(!draft.lines.length)draft.lines=[blankLine(crypto.randomUUID())];
     draft=prepareDraft(draft);
     if(!active.current)return;
     const saved=record(await rpc<BillReviewRecord>("save_purchase_bill_review",{p_id:null,p_expected_revision:null,p_hash:hash,p_payload:draft}));
     if(!active.current)return;
     seen.add(hash);
     setRecord(saved);setSource(data);setArchiveStatus("none");sourceFile.current=null;
     if(saved.status==="posted") {alreadyPosted++;lastMessage="This bill was already posted.";await restoreOriginal(saved);continue;}
     imported++;
     const retained=await persistOriginal(saved,file);
     if(retained)archived++;else errors.push(file.name+" needs its original reattached or archived again.");
     lastMessage=(ocrMessage||"Bill saved for verification.")+(retained?" Original privately archived.":" Original available on this device. Retry archive.");
    }catch(error){errors.push(file.name+" · "+errText(error));}
   }
   if(!active.current)return;
   setBatchErrors(errors);
   setMessage(files.length===1&&lastMessage?lastMessage:`${imported} pending bill${imported===1?"":"s"} · ${archived} originals archived · ${alreadyPosted} already posted`);
   if(imported||alreadyPosted)await load();
  });
 };
 const selectFiles=(e:React.ChangeEvent<HTMLInputElement>,mode:"cloud"|"device"|"manual")=>{const files=Array.from<File>(e.target.files||[]);e.target.value="";scan(files,mode);};
 const save=async()=>{if(!current||!payload||current.status!=="needs_verification")throw Error("Open a draft first.");const d=record(await rpc<BillReviewRecord>("save_purchase_bill_review",{p_id:current.id,p_expected_revision:current.revision,p_hash:current.hash,p_payload:payload}));if(active.current){setCurrent(d);setPayload(d.payload);setDirty(false);}return d;};
 const approve=()=>{if(!payload||issues.length||!window.confirm("Post this verified supplier bill? Stock, purchase records, FIFO and supplier balance will update together. Confirm once only."))return;
  void run(async()=>{const d=await save();const result=await rpc<{purchaseId:string;alreadyPosted:boolean}>("post_purchase_bill_review",{p_id:d.id,p_revision:d.revision});if(!result.purchaseId)throw Error("No posting receipt received. Reopen the queue; do not re-import.");if(!active.current)return;setCurrent({...d,status:"posted",purchaseId:result.purchaseId});setDirty(false);let refreshed=false;try{refreshed=await onPosted();}catch{/* Posting already succeeded. */}if(active.current){await load().catch(()=>{});setMessage(refreshed?"Purchase posted. Verified stock is now live.":"Purchase posted successfully. Refresh/reopen the app to update this device's catalog; do not import again.");}});
 };
 const discard=()=>{if(!current||current.status!=="needs_verification"||!window.confirm("Delete this unposted draft? No live stock will be changed."))return;void run(async()=>{const latest=record(await rpc<BillReviewRecord>("get_purchase_bill_review",{p_id:current.id}));if(latest.revision!==current.revision||latest.status!=="needs_verification")throw Error("Draft changed or already posted. Reopen before discarding.");await removeDraftOriginalBill(storeId,latest);await rpc<boolean>("discard_purchase_bill_review",{p_id:latest.id,p_revision:latest.revision});if(active.current){setCurrent(null);setPayload(null);setDirty(false);setSource("");setArchiveStatus("none");sourceFile.current=null;await load();setMessage("Draft discarded.");}});};
 const attachSource=(file:File)=>void run(async()=>{if(!current)return;const image=await readBillOriginal(file);if(image.hash!==current.hash)throw Error("Choose the original bill image for this draft.");if(!active.current)return;setSource(image.data);sourceFile.current=file;setArchiveStatus("local");const archived=await persistOriginal(current,file);if(active.current)setMessage(archived?"Original privately archived.":"Original available locally only. Retry cloud archive.");});
 const attachPhoto=(id:string,file:File)=>void run(async()=>{const image=await readInvoiceImage(file);const photo=await cropProductImage(image.data);if(active.current)lineChange(id,{photo,photoVerified:false});});
 const clickCrop=(e:React.MouseEvent<HTMLImageElement>)=>{if(!cropLine||busy)return;const rect=e.currentTarget.getBoundingClientRect(),point={x:Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width)),y:Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))};if(!firstPoint){setFirstPoint(point);setMessage("Now tap the opposite corner of the product photo.");return;}const box:PhotoBox={x:Math.min(firstPoint.x,point.x),y:Math.min(firstPoint.y,point.y),width:Math.abs(firstPoint.x-point.x),height:Math.abs(firstPoint.y-point.y)};const id=cropLine;setFirstPoint(null);void run(async()=>{const photo=await cropProductImage(source,box);if(active.current){lineChange(id,{photo,photoVerified:false});setCropLine(null);setMessage("Product crop added. Verify that it contains no invoice text or personal/payment details.");}});};
 const sourceIsPdf=source.startsWith("data:application/pdf;");
 const today=todayStr();
 const issues=useMemo(()=>payload?purchasePreflight(payload,today,products,purchases||[]):[],[payload,today,products,purchases]);
 const posted=current?.status==="posted";
 const allLines=(payload?.lines??[]).map((line,index)=>({line,index,missing:invoiceLineMissingFields(line)}));
 const visibleLines=missingOnly?allLines.filter(item=>item.missing.length):allLines;
 const totalPages=Math.max(1,Math.ceil(visibleLines.length/10)),viewPage=Math.min(page,totalPages-1);
 return <div className="overlay show jam-bill-overlay"><section className="modal wide jam-bill-review" role="dialog" aria-modal="true" aria-label="Purchase bill verification"><div className="modal-head"><h3>Purchase bill import · Owner only</h3><button type="button" aria-label="Close bill verification" disabled={busy} onClick={close}>×</button></div>
 {!connected?<p role="status">Sign in as the shop owner or Full Access manager to use the cloud verification queue.</p>:<>
 <div className="jam-review-banner"><strong>Needs verification → Verified purchase → Live stock</strong><p>Select one or more supplier bills up to 4 MB each. Review all extracted items before posting.</p></div>
 <fieldset disabled={busy} className="jam-review-fields">
 <label className="field">Read bills on this device<input aria-label="Read supplier PDF on this device" type="file" accept={purchaseFileTypes} multiple onChange={e=>selectFiles(e,"device")}/></label>
 <p className="hint">Reads text and English scans locally. The original is archived privately with your draft.</p>
 <label className="jam-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I am authorized to send this invoice to the configured AI provider.</label>
 <label className="field">Read bill files on this device<input aria-label="Read supplier invoice on this device" type="file" accept={purchaseFileTypes} multiple onChange={e=>selectFiles(e,"device")}/></label>
 <div className="jam-field-pair"><label className="field">Send bills to AI<input aria-label="Upload supplier invoice file" type="file" accept={purchaseFileTypes} multiple disabled={!consent} onChange={e=>selectFiles(e,"cloud")}/></label><label className="field">Capture bill photo<input aria-label="Capture purchase bill photo" type="file" capture="environment" accept="image/jpeg,image/png,image/webp" onChange={e=>selectFiles(e,consent?"cloud":"device")}/></label></div>
 <details><summary>Enter bill manually without AI</summary>
 <p className="hint">Save the original in the private cloud archive and enter each item yourself. No OCR request will be made.</p>
 <label className="field">Originals for manual entry<input type="file" accept={purchaseFileTypes} multiple onChange={e=>selectFiles(e,"manual")}/></label></details>
 {batchErrors.length>0&&<details open><summary>{batchErrors.length} bills need attention</summary><ul>{batchErrors.map((error,index)=><li key={index}>{error}</li>)}</ul></details>}
 <div className="section-head"><h3>Cloud verification queue · {rows.filter(r=>r.status==="needs_verification").length} pending</h3><button className="btn sm" type="button" onClick={()=>void run(load)}>Refresh queue</button></div>
 <div className="jam-review-queue">{rows.length?rows.map(r=><button key={r.id} type="button" className="jam-queue-item" onClick={()=>open(r.id)}><span><strong>{r.supplier||"Supplier unreadable"} · {r.invoiceRef||"Bill unreadable"}</strong><small>{r.invoiceDate||"Date pending"} · {r.lineCount} items · {r.total===null?"Total pending":inr(r.total)}</small></span><span className={"badge "+(r.status==="posted"?"ok":"amber")}>{r.status==="posted"?"Posted":"Needs verification"}</span></button>):<p className="hint">No bill drafts found.</p>}</div>
 {payload&&current&&<><div className="section-head"><h3>{posted?"Posted purchase":"Verify supplier bill"}</h3><span className="hint">Revision {current.revision}{dirty?" · unsaved edits":""}</span></div>
 {sourceIsPdf?<p className="hint">Download the original PDF to review every page against the draft.</p>:source?<details open={!!cropLine||undefined}><summary>Original invoice image</summary><p className="hint">{cropLine?"Tap two opposite corners around the real product photograph, not invoice text.":"Choose Crop from bill on an item to select its picture."}</p><img className={"jam-source-image"+(cropLine?" cropping":"")} src={source} alt="Supplier invoice for owner review" onClick={clickCrop}/>{cropLine&&<button type="button" className="btn sm" onClick={()=>{setCropLine(null);setFirstPoint(null);}}>Cancel crop</button>}</details>:<label className="field">Reattach original bill (same file only)<input type="file" accept={purchaseFileTypes} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)attachSource(file);}}/></label>}
 <div className="jam-field-pair"><span className="hint" role="status">{archiveStatus==="saved"?"Original saved privately in cloud":archiveStatus==="local"?"Original on this device only — archive not confirmed":"Original not loaded; reattach if needed"}</span>{archiveStatus==="local"&&sourceFile.current&&<button type="button" className="btn sm" onClick={()=>void run(async()=>{if(!current||!sourceFile.current)return;const ok=await persistOriginal(current,sourceFile.current);if(active.current)setMessage(ok?"Original privately archived.":"Archive still unavailable. Keep your source file.");})}>Retry original archive</button>}{source&&<button type="button" className="btn sm" onClick={()=>{const a=document.createElement("a");a.href=source;a.download="supplier-bill-"+current.id+"."+(sourceIsPdf?"pdf":source.startsWith("data:image/png")?"png":source.startsWith("data:image/webp")?"webp":"jpg");a.click();}}>Download original</button>}</div>
 {canRescan&&<div className="jam-stock-shortcuts"><button type="button" className="btn sm" disabled={!consent} onClick={()=>rescan("cloud")}>Retry OCR with AI</button><button type="button" className="btn sm" onClick={()=>rescan("device")}>Read saved bill on device</button></div>}
 <fieldset disabled={posted} className="jam-review-fields"><div className="formgrid"><label className="field">Supplier<input value={payload.supplier} maxLength={200} onChange={e=>change({supplier:e.target.value})}/></label><label className="field">Bill number<input value={payload.invoiceRef} maxLength={100} onChange={e=>change({invoiceRef:e.target.value})}/></label><label className="field">Original bill date<input type="date" value={payload.invoiceDate} onChange={e=>change({invoiceDate:e.target.value})}/></label><label className="field">Verified bill total (₹)<input type="number" min="0" step="0.01" value={payload.billTotal??""} onChange={e=>change({billTotal:num(e.target.value)})}/></label><label className="field">Payment status<select aria-label="Payment status" value={payload.payment} onChange={e=>change({payment:e.target.value as BillPayment|""})}><option value="">Needs verification</option>{BILL_PAYMENTS.map(p=><option key={p}>{p}</option>)}</select></label></div>
 <p className="hint">Original bill date is retained in the purchase notes. Accounting entry is booked on approval day (IST). Use verified landed unit cost including applicable freight, discounts and non-recoverable tax; the existing purchase ledger records gross purchases, not GST input credit.</p>

 <div className="jam-stock-shortcuts">
 <button type="button" className="btn sm" aria-pressed={missingOnly} onClick={()=>{setMissingOnly(value=>!value);setPage(0);}}>{missingOnly?"Show all items":`Show missing details (${allLines.filter(item=>item.missing.length).length})`}</button>
 </div>
 {visibleLines.length===0&&<p className="hint">No missing details in these items.</p>}
 {visibleLines.slice(viewPage*10,viewPage*10+10).map(({line:l,index,missing})=><details key={l.id} className="jam-review-line" open={payload.lines.length===1||undefined}><summary><span><strong>{index+1}. {l.name||"Unnamed product"}</strong><small>Qty {l.quantity??"?"}{l.printedUnit?` ${l.printedUnit}`:""} · {l.printedRate===null?"Printed rate pending":`Printed rate ${inr(l.printedRate)}`} · {l.existingId?"Restock":"New item"}</small>{missing.length>0&&<small>Missing {missing.join(", ")}</small>}</span><span className={"badge "+(l.verified&&!missing.length?"ok":"amber")}>{l.verified&&!missing.length?"Reviewed":"Needs verification"}</span></summary>
 <div className="jam-review-line-body"><ExistingPicker products={products} line={l} onSelect={p=>lineChange(l.id,p?{existingId:p.id,name:p.name,brand:p.brand,category:p.category,sellingPrice:p.sellingPrice,serialized:!!p.isMobilePhone||serializedCategory(p.category),photo:"",photoVerified:false}:{existingId:"",sellingPrice:null})}/>
 {!l.existingId&&/tempered glass|screen guard|screen protector/i.test(l.category+" "+l.name)&&<div className="jam-stock-shortcuts">{(["standard","premium"] as const).map(quality=>{const rate=glassPrice(glassPrices,quality);return rate===null?null:<button key={quality} type="button" className="btn sm" onClick={()=>lineChange(l.id,{name:importedGlassName(l.name,quality),category:GLASS_CATEGORY,sellingPrice:rate,serialized:false})}>Apply {GLASS_QUALITIES[quality]} {inr(rate)}</button>;})}</div>}
 <div className="formgrid"><label className="field">Product name<input maxLength={200} value={l.name} readOnly={!!l.existingId} onChange={e=>lineChange(l.id,{name:e.target.value})}/></label><label className="field">Brand<input maxLength={100} value={l.brand} readOnly={!!l.existingId} onChange={e=>lineChange(l.id,{brand:e.target.value})}/></label><label className="field">Category<input maxLength={100} value={l.category} readOnly={!!l.existingId} onChange={e=>lineChange(l.id,{category:e.target.value,serialized:serializedCategory(e.target.value)})}/></label><label className="field">Quantity<input type="number" min="1" step="1" value={l.quantity??""} onChange={e=>lineChange(l.id,{quantity:num(e.target.value)})}/></label><label className="field">Original printed rate ₹{l.printedUnit?` / ${l.printedUnit}`:""}<input type="number" step="0.01" value={l.printedRate??""} readOnly/></label>{l.printedLineAmount!==undefined&&<label className="field">Printed line amount ₹<input type="number" value={l.printedLineAmount} readOnly/></label>}{l.printedDiscountPercent!==undefined&&<label className="field">Printed discount %<input type="number" value={l.printedDiscountPercent} readOnly/></label>}<label className="field">Printed GST % (OCR)<input type="number" value={l.gstPercent??""} readOnly/></label><label className="field">Verified landed cost / unit ₹<input type="number" min="0" step="0.01" value={l.landedCost??""} onChange={e=>lineChange(l.id,{landedCost:num(e.target.value)})}/></label><label className="field">Selling price ₹<input type="number" min="0" step="0.01" value={l.sellingPrice??""} readOnly={!!l.existingId} onChange={e=>lineChange(l.id,{sellingPrice:num(e.target.value)})}/></label>{!l.existingId&&<><label className="field">Confidential price ₹ (optional)<input type="number" min="0" step="0.01" value={l.confidentialPrice??""} onChange={e=>lineChange(l.id,{confidentialPrice:num(e.target.value)})}/></label><label className="field">MRP ₹ (optional)<input type="number" min="0" step="0.01" value={l.mrp??""} onChange={e=>lineChange(l.id,{mrp:num(e.target.value)})}/></label></>}</div>
 <label className="jam-check"><input type="checkbox" checked={l.serialized} onChange={e=>lineChange(l.id,{serialized:e.target.checked})}/> Phone / serial-tracked item (requires dedicated IMEI registration before stock can go live)</label>
 {!l.existingId&&<div className="jam-photo-review">{isSafeProductPhoto(l.photo)&&<img src={l.photo} alt="Candidate product crop" loading="lazy"/>}<div><label className="field">Attach real product photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)attachPhoto(l.id,file);}}/></label>{source&&!sourceIsPdf&&<button type="button" className="btn sm" onClick={()=>{setCropLine(l.id);setFirstPoint(null);setMessage("Scroll to the original invoice and select two opposite corners of the product image.");}}>Crop from bill</button>}{l.photo&&<><button type="button" className="btn sm" onClick={()=>lineChange(l.id,{photo:"",photoVerified:false})}>Remove photo</button><label className="jam-check"><input type="checkbox" checked={l.photoVerified} onChange={e=>lineChange(l.id,{photoVerified:e.target.checked})}/> Real product only, no invoice or private details</label></>}</div></div>}
 <label className="jam-check"><input type="checkbox" checked={l.verified} onChange={e=>lineChange(l.id,{verified:e.target.checked})}/> I have verified this item, quantity, purchase and selling prices.</label>
 <button type="button" className="btn sm" onClick={()=>{if(window.confirm("Remove this unposted line?")){const lines=payload.lines.filter(x=>x.id!==l.id);change({lines});setPage(n=>Math.min(n,Math.max(0,Math.ceil(lines.length/10)-1)));}}}>Remove line</button></div></details>)}
 <div className="jam-field-pair"><button type="button" className="btn sm" disabled={viewPage===0} onClick={()=>setPage(viewPage-1)}>Previous 10</button><span className="hint">Page {viewPage+1} / {totalPages}</span><button type="button" className="btn sm" disabled={viewPage+1>=totalPages} onClick={()=>setPage(viewPage+1)}>Next 10</button><button type="button" className="btn sm" disabled={payload.lines.length>=100} onClick={()=>{change({lines:[...payload.lines,{...blankLine(crypto.randomUUID()),photoRequired:true}]});setMissingOnly(false);setPage(Math.floor(payload.lines.length/10));}}>+ Add missing item</button></div>
 <div className="card jam-reconcile"><div className="kv"><span>Verified landed total</span><b>{inr(reviewTotal(payload))}</b></div><div className="kv"><span>Invoice total</span><b>{payload.billTotal===null?"Pending":inr(payload.billTotal)}</b></div><div className="kv"><span>Difference</span><b>{payload.billTotal===null?"Pending":inr(reviewTotal(payload)-payload.billTotal)}</b></div><label className="jam-check"><input type="checkbox" checked={payload.reviewed} onChange={e=>change({reviewed:e.target.checked})}/> I have checked the original bill, all lines, tax allocation, prices and payment.</label></div>
 {issues.length>0&&<details><summary>{issues.length} verification checks remaining</summary><ul>{issues.slice(0,20).map((x,i)=><li key={i}>{x}</li>)}</ul></details>}
 </fieldset>
 <div className="jam-review-actions"><button type="button" className="btn" disabled={posted} onClick={()=>void run(async()=>{await save();await load();setMessage("Draft saved. Stock still unchanged.");})}>Save verification draft</button><button type="button" className="btn primary" disabled={posted||issues.length>0} onClick={approve}>Verify &amp; post purchase</button><button type="button" className="btn sm" disabled={posted} onClick={discard}>Discard draft</button></div>
 </>}
 </fieldset>{busy&&<p role="status">Working…</p>}{message&&<p role="status" className="jam-status">{message}</p>}
 </>}</section></div>;
}
