import {useMemo,useState} from "react";
import type {Database,ExchangeRecord,ReturnRecord,Sale,WarrantyClaim,XeroxEntry} from "../types";
import {inr} from "../utils/indianCurrency";

type DocumentKind="Sale"|"Return"|"Exchange"|"Cyber Cafe"|"SIM"|"Repair advance"|"Repair delivery"|"Other income";
type Receipt = {
  id:string;kind:DocumentKind;reference:string;date:string;
  customer?:string;description:string;amount:number;payment?:string;
  sale?:Sale;credit?:ReturnRecord;exchange?:ExchangeRecord;
};
const PAGE_SIZE=50;

function buildReceipts(db:Database,sales:Sale[],shopView:boolean,creditNotes:ReturnRecord[],xeroxEntries:XeroxEntry[]):Receipt[]{
  const rows:Receipt[]=sales.map(s=>({
    id:s.id,kind:"Sale",reference:s.invoiceNo,date:s.date,customer:s.customer?.name,
    description:s.items.map(i=>i.name).join(", "),amount:s.total,payment:s.payment,sale:s,
  }));
  for(const r of creditNotes)rows.push({
    id:r.id,kind:"Return",reference:r.returnNo,date:r.date,customer:r.customer?.name,description:r.invoiceNo+" · "+r.items.map(i=>i.name).join(", "),
    amount:r.subtotalRefund,payment:r.refundMethod,credit:r,
  });
  for(const x of shopView?db.exchanges:[])rows.push({
    id:x.id,kind:"Exchange",reference:x.exchangeNo,date:x.date,customer:x.customer?.name,description:x.invoiceNo+" · "+x.replacementItems.map(i=>i.name).join(", "),
    amount:x.differenceAmount,payment:x.settlementMethod,exchange:x,
  });
  for(const x of xeroxEntries)rows.push({
    id:x.id,kind:"Cyber Cafe",reference:"CYBER-"+x.id,date:x.date,description:`${x.serviceType} × ${x.copies}`,
    amount:x.totalAmount,payment:x.paymentMethod,
  });
  for(const s of shopView?db.simActivations:[])rows.push({
    id:s.id,kind:"SIM",reference:s.actNo||"SIM-"+s.id,date:s.date,description:`${s.operator} · ${s.type} · ${s.frcPlan}`,
    customer:s.customerName,amount:s.collection?.amount??s.frcAmount,payment:s.collection?.method,
  });
  for(const j of shopView?db.jobs:[]){
    if(j.advance>0)rows.push({
      id:j.id,kind:"Repair advance",reference:j.jobNo+"-ADV",date:j.receivedDate,description:j.device,
      customer:j.customerName,amount:j.advance,payment:j.advancePaymentMethod,
    });
    if(j.status==="Delivered"&&j.finalCharge!=null)rows.push({
      id:j.id,kind:"Repair delivery",reference:j.jobNo+"-DEL",date:j.deliveredDate||j.receivedDate,description:j.device,
      customer:j.customerName,amount:Math.max(0,j.finalCharge-j.advance),payment:j.deliveryPaymentMethod,
    });
  }
  for(const entry of shopView?db.extraIncome:[])rows.push({
    id:entry.id,kind:"Other income",reference:"INCOME-"+entry.id,date:entry.date,description:entry.description,
    amount:entry.amount,payment:entry.method,
  });
  return rows.sort((a,b)=>b.date.localeCompare(a.date));
}

export function BillRegister({db,sales,creditNotes,xeroxEntries,shopView,hidden,onDelivery,onWarranty,onInvoice,onClose}:{
  key?:string;db:Database;sales:Sale[];creditNotes:ReturnRecord[];xeroxEntries:XeroxEntry[];shopView:boolean;hidden:boolean;
  onWarranty?:(claim:WarrantyClaim,sale:Sale)=>void;
  onDelivery?:(ref:string)=>void;
  onInvoice:(doc:{sale?:Sale;credit?:ReturnRecord;exchange?:ExchangeRecord})=>void;
  onClose:()=>void;
}){
  const [query,setQuery]=useState("");
  const [kind,setKind]=useState("All bills");
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState<Receipt|null>(null);
  const rows=useMemo(()=>buildReceipts(db,sales,shopView,creditNotes,xeroxEntries),[db,sales,shopView,creditNotes,xeroxEntries]);
  const kinds=[...new Set(rows.map(row=>row.kind))].sort();
  const search=query.trim().toLowerCase();
  const matches=rows.filter(row=>{
    if(kind==="Warranty bills"&&!row.sale?.items.some(item=>item.warrantyEnabled))return false;
    if(kind!=="All bills"&&kind!=="Warranty bills"&&kind!==row.kind)return false;
    const deviceIds=row.sale?.items.flatMap(i=>i.selectedImeis??[])??[];
    return [row.reference,row.customer,row.description,row.sale?.customer?.phone,...deviceIds].some(x=>x?.toLowerCase().includes(search));
  });
  const pageCount=Math.max(1,Math.ceil(matches.length/PAGE_SIZE));
  const currentPage=Math.min(page,pageCount);
  if(hidden)return null;
  return <div className="overlay show"><section className="modal wide jam-bill-register" role="dialog" aria-modal="true" aria-label="Bills">
    <div className="modal-head"><h3>{selected?selected.reference:"Bills"}</h3><button type="button" aria-label="Close bills" onClick={onClose}>×</button></div>
    {selected?<div className="jam-bill-record">
      <button type="button" className="btn sm" onClick={()=>setSelected(null)}>Back to bills</button>
      <dl>
        <dt>Type</dt><dd>{selected.kind}</dd>
        <dt>Date</dt><dd>{selected.date}</dd>
        {selected.customer&&<><dt>Customer</dt><dd>{selected.customer}</dd></>}
        <dt>Item or service</dt><dd>{selected.description}</dd>
        <dt>Amount</dt><dd>{inr(selected.amount)}</dd>
        {selected.payment&&<><dt>Payment</dt><dd>{selected.payment}</dd></>}
      </dl>
      {selected.sale&&<>
        <button className="btn" onClick={()=>onInvoice(selected)}>Open bill, photos and reprint</button>
        {onDelivery&&<button className="btn" onClick={()=>onDelivery(selected.reference)}>Telegram text and PDF status</button>}
        <h4>Bill history</h4>
        <p>{selected.date} · Sale recorded · {inr(selected.amount)}</p>
        {selected.sale.editHistory?.map((e,i)=><p key={i}>{e.at} · {e.note}</p>)}
        {selected.sale.cancelledAt&&<p>{selected.sale.cancelledAt} · Cancelled · {selected.sale.cancelReason}</p>}
        {rows.filter(r=>r.credit?.saleId===selected.id||r.exchange?.saleId===selected.id).map(r=><button key={r.kind+r.id} className="btn sm" onClick={()=>onInvoice(r)}>{r.date} · {r.kind} {r.reference} · {inr(r.amount)}</button>)}
        {shopView&&(db.warrantyClaims||[]).filter(c=>c.saleId===selected.id).map(c=><p key={c.id}>{c.date} · Warranty {c.claimNo} · {c.productName} · {c.status} {onWarranty&&<button type="button" className="btn sm" onClick={()=>onWarranty(c,selected.sale!)}>Open claim and photos</button>}</p>)}
      </>}
    </div>:<>
      <div className="formgrid">
        <label className="field">Search bills<input value={query} placeholder="Bill no., customer, product or IMEI" onChange={e=>{setQuery(e.target.value);setPage(1);}}/></label>
        <label className="field">Bill type<select value={kind} onChange={e=>{setKind(e.target.value);setPage(1);}}>
          <option>All bills</option><option>Warranty bills</option>{kinds.map(type=><option key={type}>{type}</option>)}
        </select></label>
      </div>
      {!matches.length&&<p className="hint">No bills found.</p>}
      <ul className="jam-bill-rows">
        {matches.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE).map(row=><li key={row.kind+":"+row.id}>
          <button type="button" className="btn jam-bill-row" onClick={()=>{
            if(row.sale||row.credit||row.exchange)onInvoice(row);else setSelected(row);
          }}>
            <span><strong>{row.reference}</strong><small>{row.kind} · {row.date}{row.sale?.status==="Cancelled"?" · Cancelled":""}</small><small>{row.customer||row.description}</small></span>
            <span>{inr(row.amount)}</span>
          </button>
          {row.sale&&<button className="btn sm" onClick={()=>setSelected(row)}>Bill history</button>}
        </li>)}
      </ul>
      {pageCount>1&&<div className="modal-actions">
        <button type="button" className="btn sm" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</button>
        <span>{currentPage} / {pageCount}</span>
        <button type="button" className="btn sm" disabled={currentPage>=pageCount} onClick={()=>setPage(currentPage+1)}>Next</button>
      </div>}
    </>}
  </section></div>;
}
