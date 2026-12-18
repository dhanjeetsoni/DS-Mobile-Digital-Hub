import {useEffect,useRef,useState,type ChangeEvent} from "react";
import type {Sale} from "../types";
import {compressImageToBlob} from "../utils/imageCompress";
import {resolveTransactionRefs} from "../services/repository";
import {
  BILL_PHOTOS_CHANGED,MAX_BILL_PHOTOS_AT_ONCE,listBillPhotos,readCloudBillPhoto,
  stageBillPhotos,wakeBillPhotos,type BillPhotoDraft,type BillPhotoEntry,type BillPhotoScope,
} from "../services/saleBillPhotos";

export function BillPhotoPicker({drafts,onChange,disabled,onBusy,kind="bill"}:{
  drafts:BillPhotoDraft[];
  kind?:"bill"|"claim";
  onChange:(drafts:BillPhotoDraft[])=>void|Promise<void>;
  disabled?:boolean;
  onBusy?:(busy:boolean)=>void;
}){
  const working=useRef(false);
  const active=useRef(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>{
    active.current=true;
    return ()=>{
      active.current=false;
      if(working.current)onBusy?.(false);
    };
  },[onBusy]);

  const read=async(files:File[])=>{
    if(!files.length||working.current||disabled)return;
    const remaining=MAX_BILL_PHOTOS_AT_ONCE-drafts.length;
    if(files.length>remaining){setError(`Choose up to ${remaining} more bill photos.`);return;}
    working.current=true;setBusy(true);onBusy?.(true);setError("");
    try {
      const next:BillPhotoDraft[]=[];
      for(const file of files){
        if(!file.size||file.size>20*1024*1024)throw new Error("Choose a photo up to 20 MB.");
        const jpeg=await compressImageToBlob(file,{maxDimension:2300,maxBytes:900*1024,quality:0.91});
        if(jpeg.type!=="image/jpeg"||!jpeg.size||jpeg.size>900*1024)throw new Error("Photo is too large after compression. Try a closer crop.");
        next.push({id:crypto.randomUUID(),image:jpeg});
      }
      if(active.current)await onChange([...drafts,...next]);
    }catch(e){if(active.current)setError(e instanceof Error?e.message:"Could not read bill photo.");}
    finally{working.current=false;if(active.current){setBusy(false);onBusy?.(false);}}
  };

  return <div className="jam-bill-photo-picker">
    <label className="btn sm jam-bill-photo-file">
      {busy ? "Saving photo…" : "Attach " + kind + " photo"}
      <input type="file" aria-label={kind==="bill"?"Bill photo files":"Claim photo files"} accept="image/*" multiple
        disabled={disabled||busy||drafts.length>=MAX_BILL_PHOTOS_AT_ONCE} onChange={(event:ChangeEvent<HTMLInputElement>)=>{
          const files=Array.from<File>(event.currentTarget.files??[]);
          event.currentTarget.value="";
          void read(files);
        }}/>
    </label>
    {drafts.length>0&&<>
      <span className="hint" role="status">{drafts.length} {drafts.length===1?"photo":"photos"} attached</span>
      <div className="jam-bill-photo-list">{drafts.map((draft,i)=><div key={draft.id}>
        <BillPhotoImage image={draft.image} label={`New bill photo ${i+1}`}/>
        <button type="button" className="btn sm" disabled={disabled||busy} onClick={async()=>{
          if(working.current)return;
          working.current=true;setBusy(true);onBusy?.(true);setError("");
          try{await onChange(drafts.filter(p=>p.id!==draft.id));}
          catch{if(active.current)setError("Could not remove the photo. Try again.");}
          finally{working.current=false;if(active.current){setBusy(false);onBusy?.(false);}}
        }}>Remove photo {i+1}</button>
      </div>)}</div>
    </>}
    {error&&<p role="alert" className="hint">{error}</p>}
  </div>;
}

export function BillPhotoImage({image,label}:{image:Blob;label:string}){
  const [url,setUrl]=useState("");
  useEffect(()=>{
    const next=URL.createObjectURL(image);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[image]);
  const [enlarged,setEnlarged]=useState(false);
  if(!url)return null;
  return <button type="button" className={`jam-bill-photo ${enlarged?"expanded":""}`} aria-pressed={enlarged} onClick={()=>setEnlarged(value=>!value)}>
    <img src={url} alt={label}/>
  </button>;
}

export function SaleBillPhotos({scope,sale}:{key?:string;scope:BillPhotoScope|null;sale:Sale}){
  const [photos,setPhotos]=useState<BillPhotoEntry[]>([]);
  const [drafts,setDrafts]=useState<BillPhotoDraft[]>([]);
  const [downloaded,setDownloaded]=useState<Record<string,Blob>>({});
  const [saving,setSaving]=useState(false);
  const [message,setMessage]=useState("");
  const [cloudFailed,setCloudFailed]=useState(false);
  const [revision,setRevision]=useState(0);
  const [opened,setOpened]=useState(false);
  const bump=()=>setRevision(value=>value+1);
  useEffect(()=>{
    if(!opened)return;
    window.addEventListener(BILL_PHOTOS_CHANGED,bump);
    window.addEventListener("online",bump);
    return ()=>{
      window.removeEventListener(BILL_PHOTOS_CHANGED,bump);
      window.removeEventListener("online",bump);
    };
  },[opened]);
  const storeId=scope?.storeId,profileId=scope?.profileId;
  useEffect(()=>{
    if(!opened)return;
    let active=true;
    const actor=storeId&&profileId?{storeId,profileId}:null;
    void listBillPhotos(actor,sale,resolveTransactionRefs).then(result=>{
      if(active){setPhotos(result.photos);setCloudFailed(result.cloudFailed);}
    }).catch(()=>{if(active)setMessage("Could not open the photos on this device.");});
    return ()=>{active=false;};
  },[opened,revision,sale,storeId,profileId]);

  const save=async()=>{
    if(!drafts.length||saving)return;
    setSaving(true);setMessage("");
    try{
      await stageBillPhotos(scope,sale,drafts);
      setDrafts([]);setMessage(scope?"Photos saved on this device. Cloud sync runs when connected.":"Photos saved on this device.");
      wakeBillPhotos();
    }catch{setMessage("Photos could not be saved. Retry before closing this bill.");}
    finally{setSaving(false);}
  };

  const openPhoto=async(photo:BillPhotoEntry)=>{
    if(!scope||!photo.path)return;
    setMessage("");
    try{
      const image=await readCloudBillPhoto(scope,photo.path);
      setDownloaded(current=>({...current,[photo.id]:image}));
    }catch{setMessage("Could not open this cloud photo. Try again when connected.");}
  };

  return <details className="jam-bill-attachments" onToggle={e=>setOpened(e.currentTarget.open)}>
    <summary>Bill photos</summary>
    {opened&&<>
      <BillPhotoPicker drafts={drafts} onChange={setDrafts} disabled={saving}/>
      {drafts.length>0&&<button type="button" className="btn sm primary" disabled={saving} onClick={()=>void save()}>Save bill photos</button>}
      {message&&<p className="hint" role="status">{message}</p>}
      {cloudFailed&&<p className="hint">Cloud photos unavailable. <button type="button" className="btn sm" onClick={()=>{bump();wakeBillPhotos();}}>Check again</button></p>}
      <div className="jam-bill-photo-list">{photos.map((photo,i)=>{
        const image=photo.image??downloaded[photo.id];
        return <div key={photo.id}>
          {image?<BillPhotoImage image={image} label={`Saved bill photo ${i+1}`}/>:<button type="button" className="btn sm" onClick={()=>void openPhoto(photo)}>Open photo {i+1}</button>}
          <div className="hint">{photo.status==="pending"?"Waiting for cloud sync":photo.status==="saved"?"Cloud saved":"Saved on this device"}</div>
        </div>;
      })}</div>
      {photos.some(photo=>photo.status==="pending")&&<button type="button" className="btn sm" onClick={()=>{bump();wakeBillPhotos();}}>Retry photo sync</button>}
      {!photos.length&&!cloudFailed&&<p className="hint">No saved photos on this bill.</p>}
    </>}
  </details>;
}
