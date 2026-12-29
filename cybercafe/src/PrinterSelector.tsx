import {useEffect,useRef,useState} from "react";
import {Printer,RefreshCw,Wifi,Usb,Settings,Trash2} from "lucide-react";
import {android,checkNetworkPrinter,forgetNetworkPrinter,getSelectedPrinter,invoke,isTauri,listPrinters,saveNetworkPrinter,savedNetworkPrinters,setSelectedPrinter,type PrinterDevice} from "./native";
const labels:Record<string,string>={ready:"Ready",printing:"Printing",offline:"Offline",attention:"Needs attention",unknown:"Status unknown",attached:"USB attached",system:"System picker",unavailable:"Unavailable"};
export default function PrinterSelector(){
 const [devices,setDevices]=useState<PrinterDevice[]>([]),[network,setNetwork]=useState<PrinterDevice[]>(savedNetworkPrinters),[choice,setChoice]=useState(getSelectedPrinter),[busy,setBusy]=useState(false),[address,setAddress]=useState(""),[error,setError]=useState(""),[showNetwork,setShowNetwork]=useState(false);
 const running=useRef(false),mounted=useRef(true);
 function select(id:string){setSelectedPrinter(id);setChoice(id);}
 async function refresh(){if(!isTauri()||running.current)return;running.current=true;setBusy(true);setError("");try{
  const native=await listPrinters();if(mounted.current)setDevices(native);
  const found=await Promise.all(savedNetworkPrinters().map(async p=>{try{return await checkNetworkPrinter(p.id.slice(4));}catch{return {...p,status:"offline",detail:"Network printer did not respond. Check power, Wi-Fi and address."};}}));
  if(mounted.current)setNetwork(found);
 }catch(e){if(mounted.current)setError(String(e));}
 finally{running.current=false;if(mounted.current)setBusy(false)}}
 useEffect(()=>{mounted.current=true;void refresh();const interval=setInterval(()=>void refresh(),30000);return()=>{mounted.current=false;clearInterval(interval)}},[]);
 async function add(){if(running.current||!address.trim())return;running.current=true;setBusy(true);setError("");try{const p=await checkNetworkPrinter(address.trim());saveNetworkPrinter(p);setNetwork(n=>[p,...n.filter(x=>x.id!==p.id)]);setAddress("");if(p.direct)select(p.id);}catch(e){setError(String(e))}finally{running.current=false;setBusy(false)}}
 const all=[...devices,...network],selected=choice?all.find(p=>p.id===choice):all.find(p=>p.isDefault&&(p.direct||p.kind==="system"));
 return <section className="printer-panel"><header><h3><Printer size={18}/> Connected printers</h3><button className="icon-button" aria-label="Refresh printers" disabled={busy||!isTauri()} onClick={()=>void refresh()}><RefreshCw size={18}/></button></header>
 {!isTauri()?<p className="muted">Install the app to detect printers and send print jobs directly.</p>:<>
 <label className="field"><span>Print destination</span><select value={choice} onChange={e=>select(e.target.value)}><option value="">System default</option>{choice&&!all.some(p=>p.id===choice)&&<option value={choice}>Previously selected (unavailable)</option>}{all.filter(p=>p.direct||p.kind==="system"||p.id===choice).map(p=><option value={p.id} key={p.id}>{p.name}{p.isDefault?" (default)":""}</option>)}</select></label>
 {busy&&<small role="status">Checking printers…</small>}{error&&<p className="error" role="alert">{error}</p>}
 {!busy&&!all.length&&<p className="muted">No printer detected. Connect and install the driver, then refresh.</p>}
 {selected&&<div className="printer-selected"><strong>{selected.name}</strong><span className={"printer-state "+selected.status}>{labels[selected.status]||selected.status}</span><small>{selected.detail}</small>{selected.kind==="ipp"&&<button className="btn" disabled={busy} onClick={()=>{forgetNetworkPrinter(selected.id);setNetwork(n=>n.filter(x=>x.id!==selected.id));setChoice(getSelectedPrinter())}}><Trash2 size={14}/> Forget</button>}</div>}
 {choice&&!selected&&!busy&&<p className="error">Selected printer is unavailable. Refresh or change the destination.</p>}
 {all.filter(p=>p.id!==selected?.id).map(p=><div className="printer-device" key={p.id}><div>{p.kind==="usb"?<Usb size={16}/>:p.kind==="ipp"?<Wifi size={16}/>:<Printer size={16}/>}<strong>{p.name}</strong><span className={"printer-state "+p.status}>{labels[p.status]||p.status}</span></div><small>{p.detail}</small>{p.kind==="ipp"&&<button className="btn" disabled={busy} onClick={()=>{forgetNetworkPrinter(p.id);setNetwork(n=>n.filter(x=>x.id!==p.id));setChoice(getSelectedPrinter())}}><Trash2 size={14}/> Forget</button>}</div>)}
 <div className="row-actions">{android()&&<button className="btn" onClick={()=>void invoke("print_system_settings").catch(e=>setError(String(e)))}><Settings size={16}/> Print settings</button>}<button className="btn" onClick={()=>setShowNetwork(s=>!s)}><Wifi size={16}/> {showNetwork?"Close network setup":"Add Wi-Fi printer"}</button></div>
 {showNetwork&&<><label className="field"><span>Local printer IP / IPP address</span><input value={address} onChange={e=>setAddress(e.target.value)} placeholder="192.168.1.50"/></label><button className="btn primary" disabled={busy||!address.trim()} onClick={()=>void add()}>Check & save printer</button><p className="muted">Direct IPP needs a printer that accepts PDF and actual-size printing. Otherwise use its normal driver.</p></>}
 <small className="muted">{android()?"Android's printer picker shows printers exposed by installed services. USB detection alone is not proof of print readiness.":"Windows reports installed queues and their status; actual hardware connectivity depends on the driver."}</small>
 </>}
 </section>;
}
