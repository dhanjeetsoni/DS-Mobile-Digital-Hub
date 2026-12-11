import {useState, type FormEvent} from "react";
import {isCloudConfigured, supabase} from "../services/supabaseClient";
import {todayStr} from "../utils/fifoEngine";
import {inr} from "../utils/indianCurrency";

type Kind = "e_invoice" | "e_way_bill";
const labels = {e_invoice:"E-invoice IRN",e_way_bill:"E-way bill number"} as const;
type PortalEntry = {kind:Kind; reference:string; date:string; acknowledgement:string|null; voidedAt:string|null; voidReason:string|null};
type Register = {invoice:string; date:string; total:number; status:string; references:PortalEntry[]};

export function GstPortalRegister() {
  const [invoice,setInvoice] = useState("");
  const [register,setRegister] = useState<Register|null>(null);
  const [kind,setKind] = useState<Kind>("e_invoice");
  const [reference,setReference] = useState("");
  const [date,setDate] = useState(todayStr());
  const [ack,setAck] = useState("");
  const [attested,setAttested] = useState(false);
  const [voiding,setVoiding] = useState<PortalEntry|null>(null);
  const [reason,setReason] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");

  async function submit(args:Record<string,unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const {data,error:rpcError} = await supabase.rpc("gst_portal_reference_register",args);
      if (rpcError || !data) throw Error(rpcError?.message || "The invoice register is unavailable.");
      setRegister(data as Register);
      setReference("");
      setAck("");
      setAttested(false);
      setVoiding(null);
      setReason("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The invoice register is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  function find(event:FormEvent) {
    event.preventDefault();
    if (invoice.trim()) void submit({p_invoice:invoice.trim()});
  }

  function save(event:FormEvent) {
    event.preventDefault();
    if (!register || !attested) return;
    void submit({p_invoice:register.invoice,p_kind:kind,p_reference:reference,p_date:date,
      p_acknowledgement:kind==="e_invoice"?ack:null});
  }

  const existing = register?.references.find(r=>r.kind===kind && !r.voidedAt);
  return <section className="card">
    <h3>E-invoice and e-way bill references</h3>
    <p className="hint">Record an IRN or e-way bill already issued for a confirmed sale. Enter the details shown on the official portal. Automatic issuance requires a registered provider.</p>
    {!isCloudConfigured ? <p>Connect the shop account to use the register.</p> : <>
      <form onSubmit={find}>
        <label className="field">Confirmed invoice number
          <input value={invoice} maxLength={120} required disabled={busy} onChange={event=>{setInvoice(event.target.value);setRegister(null);setVoiding(null);setError("");}}/>
        </label>
        <button className="btn sm" disabled={busy}>Find invoice</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {register && <>
        <p>{register.invoice} · {register.date} · {inr(register.total)} · {register.status}</p>
        {register.references.map(entry=><div className="card" key={entry.kind+entry.reference}>
          <strong>{labels[entry.kind]}</strong>
          <p style={{overflowWrap:"anywhere"}}>{entry.reference}</p>
          <p>{entry.date}{entry.acknowledgement && " · Acknowledgement "+entry.acknowledgement}</p>
          {entry.voidedAt ? <p>Withdrawn from register · {entry.voidReason}</p> :
            <button type="button" className="btn sm" disabled={busy} onClick={()=>{setVoiding(entry);setReason("");}}>Withdraw recorded reference</button>}
        </div>)}
        {voiding && <form onSubmit={event=>{
          event.preventDefault();
          void submit({p_invoice:register.invoice,p_kind:voiding.kind,p_reference:voiding.reference,p_void_reason:reason});
        }}>
          <label className="field">Reason for withdrawal
            <input value={reason} minLength={4} maxLength={500} required onChange={event=>setReason(event.target.value)}/>
          </label>
          <p className="hint">This records a withdrawal in the shop register. Cancel any official document on its issuing portal.</p>
          <button type="submit" className="btn sm" disabled={busy}>Confirm withdrawal</button>
          <button type="button" className="btn sm" disabled={busy} onClick={()=>setVoiding(null)}>Close</button>
        </form>}
        {register.status!=="Cancelled" && !voiding && <form onSubmit={save}>
          <label className="field">Document type
            <select value={kind} onChange={event=>{setKind(event.target.value as Kind);setReference("");setAck("");setAttested(false);}}>
              {Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {existing ? <p className="hint">A current reference is already recorded for this document type.</p> : <>
            <label className="field">{labels[kind]}
              <input value={reference} required pattern={kind==="e_invoice"?"[0-9a-fA-F]{64}":"[0-9]{12}"}
                maxLength={kind==="e_invoice"?64:12} inputMode={kind==="e_invoice"?"text":"numeric"}
                onChange={event=>{setReference(event.target.value.trim());setAttested(false);}}/>
            </label>
            {kind==="e_invoice" && <label className="field">Acknowledgement number
              <input value={ack} required pattern="[0-9]{1,24}" inputMode="numeric" maxLength={24}
                onChange={event=>{setAck(event.target.value.trim());setAttested(false);}}/>
            </label>}
            <label className="field">Date issued on portal
              <input type="date" min={register.date} max={todayStr()} value={date} required onChange={event=>{setDate(event.target.value);setAttested(false);}}/>
            </label>
            <label className="field"><span><input type="checkbox" checked={attested} onChange={event=>setAttested(event.target.checked)}/> I matched the official document to this invoice.</span></label>
            <button className="btn sm primary" disabled={!attested||busy}>Save reference</button>
          </>}
        </form>}
      </>}
    </>}
  </section>;
}
