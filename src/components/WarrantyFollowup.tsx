import {useEffect,useRef,useState} from "react";
import type {Sale,WarrantyClaim} from "../types";
import {supabase} from "../services/supabaseClient";
import {resolveTransactionRefs} from "../services/repository";
import {listWarrantyPhotos,readCloudBillPhoto,restoreBillPhotoArchiveFile,type BillPhotoDraft,type BillPhotoScope} from "../services/saleBillPhotos";
import {BillPhotoImage,BillPhotoPicker} from "./BillPhotos";

type Details={supplier?:string;supplierSent?:string;replacementReceived?:string;replacementRef?:string;notes?:string;updatedAt?:string};
type Props={key?:string;scope:BillPhotoScope;claim:WarrantyClaim;sale?:Sale;onClose:()=>void;onInvoice:(sale:Sale)=>void};

export function WarrantyFollowup({scope,claim,sale,onClose,onInvoice}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [details,setDetails]=useState<Details>({});
  const [links,setLinks]=useState<{saleId:string;claimId:string}>();
  const [paths,setPaths]=useState<string[]>([]);
  const [drafts,setDrafts]=useState<BillPhotoDraft[]>([]);
  const [opened,setOpened]=useState<{path:string;image:Blob}>();
  const [busy,setBusy]=useState(true);
  const [preparing,setPreparing]=useState(false);
  const [notice,setNotice]=useState("");
  const active=useRef(false);
  const {storeId,profileId}=scope;
  useEffect(()=>{
    const panel=dialog.current!;
    panel.showModal();
    active.current=true;
    let cancelled=false;
    async function load(){
      try{
        if(!sale)throw Error("Original bill is unavailable on this device.");
        const {saleId}=await resolveTransactionRefs(storeId,sale,[]);
        const {data,error}=await supabase.rpc("warranty_claim_followup",{p_store_id:storeId,p_claim_no:claim.claimNo,p_sale_id:saleId});
        if(error)throw Error(error.message);
        const claimId=String(data.claimId);
        if(cancelled)return;
        setDetails(data.details??{});
        setLinks({saleId,claimId});
        const photos=await listWarrantyPhotos({storeId,profileId},saleId,claimId);
        if(!cancelled)setPaths(photos);
      }catch(error){
        if(!cancelled)setNotice(error instanceof Error?error.message:"Could not open the claim.");
      }finally{if(!cancelled)setBusy(false);}
    }
    void load();
    return ()=>{cancelled=true;active.current=false;panel.close();};
  },[storeId,profileId,sale,claim.claimNo]);

  async function save(){
    if(!links||busy||preparing)return;
    setBusy(true);setNotice("");
    try{
      const {data,error}=await supabase.rpc("warranty_claim_followup",{
        p_store_id:storeId,p_claim_no:claim.claimNo,p_sale_id:links.saleId,p_changes:details,p_expected:details.updatedAt??null,
      });
      if(error)throw Error(error.message);
      if(!active.current)return;
      setDetails(data.details);
      for(const draft of drafts){
        if(!active.current)return;
        const name=[links.saleId,links.claimId,draft.id+".jpg"].join("--");
        const bytes=new Uint8Array(await draft.image.arrayBuffer());
        await restoreBillPhotoArchiveFile(scope,name,bytes);
        const path=[storeId,links.saleId,links.claimId,draft.id+".jpg"].join("/");
        const saved=new Uint8Array(await (await readCloudBillPhoto(scope,path)).arrayBuffer());
        if(saved.length!==bytes.length||saved.some((byte,i)=>byte!==bytes[i]))throw Error("Photo read-back mismatch. The draft is retained.");
        if(active.current)setDrafts(previous=>previous.filter(photo=>photo.id!==draft.id));
      }
      if(!active.current)return;
      const photos=await listWarrantyPhotos(scope,links.saleId,links.claimId);
      if(active.current){setPaths(photos);setNotice("Follow-up saved.");}
    }catch(error){
      if(active.current)setNotice(error instanceof Error?error.message:"Could not save warranty follow-up.");
    }finally{if(active.current)setBusy(false);}
  }

  const imeis=sale?.items.filter(item=>item.productId===claim.productId).flatMap(item=>item.selectedImeis??[])??[];
  return <dialog ref={dialog} className="modal wide" aria-labelledby="warranty-followup-title" onCancel={e=>{e.preventDefault();if(!busy&&!drafts.length)onClose();}}>
    <div className="modal-head"><h3 id="warranty-followup-title">{claim.claimNo} · Warranty follow-up</h3>
      <button type="button" className="btn sm" disabled={busy||preparing} onClick={()=>{if(!drafts.length||window.confirm("Discard unsaved claim photos?"))onClose();}}>Close</button>
    </div>
    <p>{claim.productName} · {claim.status} · {claim.invoiceNo}</p>
    {claim.warrantyEnd&&<p>Warranty through {claim.warrantyEnd}</p>}
    {imeis.length>0&&<p>Original invoice IMEI {imeis.join(", ")}</p>}
    {sale&&<button type="button" className="btn sm" disabled={busy||preparing||drafts.length>0} onClick={()=>onInvoice(sale)}>Open original bill</button>}
    {links&&<>
      <div className="formgrid">
        <label className="field">Supplier<input maxLength={160} value={details.supplier??""} disabled={busy} onChange={e=>setDetails({...details,supplier:e.target.value})}/></label>
        <label className="field">Sent to supplier<input type="date" value={details.supplierSent??""} disabled={busy} onChange={e=>setDetails({...details,supplierSent:e.target.value})}/></label>
        <label className="field">Replacement received<input type="date" value={details.replacementReceived??""} disabled={busy} onChange={e=>setDetails({...details,replacementReceived:e.target.value})}/></label>
        <label className="field">Replacement reference or IMEI<input maxLength={120} value={details.replacementRef??""} disabled={busy} onChange={e=>setDetails({...details,replacementRef:e.target.value})}/></label>
        <label className="field full">Follow-up notes<textarea maxLength={1200} value={details.notes??""} disabled={busy} onChange={e=>setDetails({...details,notes:e.target.value})}/></label>
      </div>
      <BillPhotoPicker kind="claim" drafts={drafts} onChange={setDrafts} disabled={busy} onBusy={setPreparing}/>
      <div className="jam-bill-photo-list">{paths.map((path,index)=><div key={path}>
        <button type="button" className="btn sm" disabled={busy} onClick={async()=>{
          try{const image=await readCloudBillPhoto(scope,path);if(active.current)setOpened({path,image});}
          catch{if(active.current)setNotice("Could not load this claim photo.");}
        }}>View claim photo {index+1}</button>
        {opened?.path===path&&<BillPhotoImage image={opened.image} label={"Claim photo "+(index+1)}/>}
      </div>)}</div>
      <div className="modal-actions"><button type="button" className="btn primary" disabled={busy||preparing} onClick={()=>void save()}>Save follow-up</button></div>
    </>}
    {notice&&<p role="status">{notice}</p>}
  </dialog>;
}
