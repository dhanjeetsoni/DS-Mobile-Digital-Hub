import {formatOriginalPosBill} from "./pos-bill.ts";
import {DEFAULT_RECEIPT_SHOP,formatServiceBill,telegramFailure} from "./delivery-contract.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-cron-secret","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:cors});
function secret(){const r=Deno.env.get("SUPABASE_SECRET_KEYS");if(r){try{return JSON.parse(r).default}catch{}}return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";}
function pub(){const r=Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");if(r){try{return JSON.parse(r).default}catch{}}return Deno.env.get("SUPABASE_ANON_KEY")||"";}
const clean=(x:unknown)=>String(x??"-").replace(/[\x00-\x1f\x7f]/g," ").trim();
const esc=(s:string)=>s.replace(/₹/g,"INR ").replace(/[^\x20-\x7e]/g,"?").replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)");
function pdf(lines:string[]){const wrapped=lines.flatMap(s=>{const a=clean(s);return a.match(/.{1,88}/gu)||[""];});const pages:string[][]=[];for(let i=0;i<wrapped.length;i+=45)pages.push(wrapped.slice(i,i+45));if(!pages.length)pages.push(["Bill"]);const objs=["<< /Type /Catalog /Pages 2 0 R >>","", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];const kids:string[]=[];for(const [n,page] of pages.entries()){const i=objs.length+1;kids.push(i+" 0 R");const body=["BT","/F1 10 Tf","40 800 Td",...page.flatMap((x,k)=>[k?"0 -16 Td":"",`(${esc(x)}) Tj`]),"0 -22 Td",`(Page ${n+1} of ${pages.length}) Tj`,"ET"].filter(Boolean).join("\n");objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${i+1} 0 R >>`,`<< /Length ${body.length} >>\nstream\n${body}\nendstream`);}objs[1]=`<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;let out="%PDF-1.4\n",offs=[0];for(let i=0;i<objs.length;i++){offs.push(out.length);out+=`${i+1} 0 obj\n${objs[i]}\nendobj\n`;}const x=out.length;out+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`;for(let i=1;i<offs.length;i++)out+=`${String(offs[i]).padStart(10,"0")} 00000 n \n`;out+=`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;return new TextEncoder().encode(out);}
class DeliveryError extends Error{constructor(message:string,public retrySeconds=0,public review=false){super(message)}}
async function telegram(token:string,method:string,body:FormData|Record<string,unknown>){let r:Response;try{r=await fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",...(body instanceof FormData?{body}:{headers:{"content-type":"application/json"},body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});}catch{throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: Telegram response uncertain",0,true);}const b=await r.json().catch(()=>null);if(!b)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: Telegram returned an unreadable response",0,true);if(!r.ok||!b.ok){const f=telegramFailure(r.status,b);throw new DeliveryError(f.message,f.retrySeconds,f.review);}const id=b.result?.message_id;if(!Number.isSafeInteger(id)||id<=0)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: missing Telegram message ID",0,true);return String(id);}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
 const url=Deno.env.get("SUPABASE_URL")||"",admin=createClient(url,secret()),token=Deno.env.get("TELEGRAM_BOT_TOKEN");
 const cronSecret=Deno.env.get("CRON_SECRET")||"",provided=req.headers.get("x-cron-secret")||"";
 const cron=!!cronSecret&&!!provided&&provided===cronSecret;let store:string|null=null;
 if(!cron){const auth=req.headers.get("Authorization");if(!auth)return json({error:"Unauthorized"},401);const user=createClient(url,pub(),{global:{headers:{Authorization:auth}}});const {data:{user:u}}=await user.auth.getUser();if(!u)return json({error:"Unauthorized"},401);const {data:allowed,error:accessError}=await user.rpc("current_account_allowed");if(accessError||allowed!==true)return json({error:"Account access denied"},403);const {data:p,error:pe}=await admin.from("profiles").select("store_id").eq("id",u.id).maybeSingle();if(pe||!p?.store_id)return json({error:"Store membership not found"},403);store=p.store_id;}
 if(!token)return json({error:"Telegram bot not configured; queued bills retained"},503);
 const staleAt=new Date(Date.now()-10*60_000).toISOString();let stale=admin.from("telegram_outbox").update({status:"failed",last_error:"DELIVERY_REVIEW_REQUIRED: interrupted send; confirm delivery before retry"}).eq("status","sending").or(`claimed_at.lt.${staleAt},and(claimed_at.is.null,created_at.lt.${staleAt})`);if(store)stale=stale.eq("store_id",store);if((await stale).error)throw Error("Queue recovery failed");
 let q=admin.from("telegram_outbox").select("id,chat_id,message,attempts,sale_id,invoice_id,store_id,telegram_message_id,telegram_document_id,bill_source_key,bill_payload").eq("status","pending").lte("next_attempt_at",new Date().toISOString()).order("created_at",{ascending:true}).limit(cron?30:10);if(store)q=q.eq("store_id",store);
 const {data:rows,error}=await q;if(error)throw Error("Queue query failed");let sent=0,failed=0,waiting=0;
 const storeNames = new Map<string, string>();
 for(const row of rows||[]){const bill=!!(row.sale_id||row.bill_payload||row.bill_source_key);const attempts=Number(row.attempts||0)+1;
 const claim=await admin.from("telegram_outbox").update({status:"sending",claimed_at:new Date().toISOString(),attempts}).eq("id",row.id).eq("status","pending").eq("attempts",row.attempts).select("id").maybeSingle();if(claim.error){failed++;continue;}if(!claim.data)continue;
 const checkpoint=async(values:Record<string,unknown>)=>{const result=await admin.from("telegram_outbox").update(values).eq("id",row.id).eq("status","sending").eq("attempts",attempts).select("id").maybeSingle();if(result.error||!result.data)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: delivery claim/checkpoint lost",0,true);};
 try{let chat=row.chat_id;let text=clean(row.message),lines:string[]=[],reference="notice",textId=row.telegram_message_id,documentId=row.telegram_document_id;
 if(bill){
 const {data:ownerChat,error:ce}=await admin.rpc("owner_bill_chat",{p_store:row.store_id});if(ce)throw Error("Owner route unavailable");
 if(!ownerChat){waiting++;await checkpoint({status:"pending",claimed_at:null,last_error:"OWNER_TELEGRAM_NOT_CONNECTED",next_attempt_at:new Date(Date.now()+120000).toISOString(),attempts:row.attempts});continue;}
 if((textId||documentId)&&chat!==ownerChat)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: owner connection changed during delivery",0,true);
 chat=ownerChat;await checkpoint({chat_id:chat});
 let shopName = storeNames.get(row.store_id);
 if (!shopName) {
  const {data:shop,error:shopError} = await admin.from("store_state").select("name:state->settings->>shopName").eq("store_id",row.store_id).maybeSingle();
  if (shopError) throw Error("Receipt shop lookup failed");
  shopName = clean(shop?.name || DEFAULT_RECEIPT_SHOP).slice(0,150) || DEFAULT_RECEIPT_SHOP;
  storeNames.set(row.store_id,shopName);
 }
 if(row.sale_id&&row.bill_payload?.schema==="pos-v1"){const frozen=formatOriginalPosBill(row.bill_payload,clean,shopName);if(!frozen)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: invalid original POS snapshot",0,true);reference=frozen.reference;lines=frozen.lines;
 }else if(row.sale_id){
 const {data:s,error:se}=await admin.from("sales").select("invoice_no,customer_name,customer_phone,payment_method,total,subtotal,discount,tax,amount_paid,due_amount,created_at,created_by,status,finance_loan_amount,finance_net_receivable").eq("id",row.sale_id).eq("store_id",row.store_id).maybeSingle();if(se||!s)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: sale source missing",0,true);
 const {data:items,error:ie}=await admin.from("sale_items").select("quantity,unit_price,service_name,is_gift,stock_unit,products(model,brand)").eq("sale_id",row.sale_id).order("id").limit(1001);if(ie||!items||!items.length||items.length>1000)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: incomplete or oversized invoice items",0,true);
 const {data:actor}=s.created_by?await admin.from("profiles").select("full_name,staff_name").eq("id",s.created_by).eq("store_id",row.store_id).maybeSingle():{data:null};reference=clean(s.invoice_no);
 const date=new Date(s.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"});
 lines=[shopName,"Invoice: "+reference,"Date (IST): "+date,"Sold by: "+clean(actor?.staff_name||actor?.full_name||"Staff"),"Customer: "+clean(s.customer_name||"Walk-in"),"Phone: "+clean(s.customer_phone),"Payment: "+clean(s.payment_method),"Status: "+clean(s.status),"Items:",...items.map((i:any)=>clean(i.service_name||i.products?.model||i.products?.brand||"Item")+" x "+i.quantity+(i.stock_unit==="meter"?" m":"")+" @ INR "+i.unit_price+(i.stock_unit==="meter"?"/m":"")+(i.is_gift?" (gift)":"")),"Subtotal: INR "+s.subtotal,"Discount: INR "+s.discount,"Tax: INR "+s.tax,"Total: INR "+s.total,"Paid: "+(s.amount_paid==null?"Not recorded":"INR "+s.amount_paid),"Due: "+(s.due_amount==null?"Not recorded":"INR "+s.due_amount)];
 if(s.finance_loan_amount!=null)lines.push("Finance loan: INR "+s.finance_loan_amount);
 }else{const frozen=formatServiceBill(row.bill_payload,clean,shopName);if(!frozen)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: invalid service bill data",0,true);reference=frozen.reference;lines=frozen.lines;}
 text=lines.join("\n");if(text.length>3800)text=lines.slice(0,8).join("\n")+"\nSee attached complete bill PDF.\n"+lines.slice(-5).join("\n");text=text.slice(0,4000);
 }
 if(!chat)throw new DeliveryError("No destination configured",120);
 const verifyDestination=async()=>{await checkpoint({claimed_at:new Date().toISOString()});if(bill){const {data:current,error:routeError}=await admin.rpc("owner_bill_chat",{p_store:row.store_id});if(routeError||current!==chat)throw new DeliveryError("DELIVERY_REVIEW_REQUIRED: owner route changed or unavailable",0,true);}};
 if(!textId){await verifyDestination();textId=await telegram(token,"sendMessage",{chat_id:chat,text:bill?text:String(row.message).slice(0,4000)});await checkpoint({telegram_message_id:textId});}
 if(bill&&!documentId){await verifyDestination();const form=new FormData();form.append("chat_id",chat);form.append("caption","Bill "+reference.slice(0,180));form.append("document",new Blob([pdf(lines)],{type:"application/pdf"}),reference.replace(/[^a-zA-Z0-9_-]/g,"_").slice(0,120)+".pdf");documentId=await telegram(token,"sendDocument",form);await checkpoint({telegram_document_id:documentId});}
 await checkpoint({status:"sent",sent_at:new Date().toISOString(),last_error:null,claimed_at:null,telegram_message_id:textId,telegram_document_id:documentId});sent++;
 }catch(e){failed++;const review=e instanceof DeliveryError&&e.review;const delay=Math.max(e instanceof DeliveryError?e.retrySeconds*1000:0,Math.min(3600000,2000*Math.pow(2,Math.min(attempts,11))));await admin.from("telegram_outbox").update({status:review||attempts>=12?"failed":"pending",claimed_at:null,next_attempt_at:new Date(Date.now()+delay).toISOString(),last_error:e instanceof DeliveryError?e.message:attempts>=12?"DELIVERY_REVIEW_REQUIRED: retry limit reached":"Queue processing failed; retry scheduled"}).eq("id",row.id).eq("status","sending").eq("attempts",attempts);}
 }
 return json({sent,failed,waiting,processed:(rows||[]).length});
 }catch{return json({error:"Telegram queue processing unavailable"},500);}
});