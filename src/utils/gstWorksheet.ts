// Review-only GST worksheet. No accounting, invoice or inventory writes.
export type GstMode="intra-state"|"intra-ut"|"inter-state";
export type GstTreatment="taxable"|"nil-rated"|"exempt"|"non-gst";
export type GstLine={name:string;hsn:string;quantity:string;rate:string;discount:string;taxRate:string;inclusive:boolean;treatment:GstTreatment};
const decimal=(s:string,scale:number,max:bigint)=>{
 if(!new RegExp("^\\d{1,12}(?:\\.\\d{1,"+scale+"})?$").test(s.trim()))throw Error("Enter a valid non-negative decimal.");
 const [whole,frac=""]=s.trim().split(".");const v=BigInt(whole)*10n**BigInt(scale)+BigInt(frac.padEnd(scale,"0"));if(v>max)throw Error("Amount exceeds worksheet limit.");return v;
};
const divide=(n:bigint,d:bigint)=>(n+d/2n)/d;
const money=(n:bigint)=>Number(n)/100;
export function gstWorksheet(lines:GstLine[],mode:GstMode){
 if(!["intra-state","intra-ut","inter-state"].includes(mode))throw Error("Select a valid tax jurisdiction.");
 if(!lines.length||lines.length>100)throw Error("Enter 1–100 lines.");
 const result=lines.map((l,i)=>{
  try{
   if(!l.name.trim())throw Error("Item name required.");
   if(l.hsn.trim()&&!/^\d{4,8}$/.test(l.hsn.trim()))throw Error("HSN/SAC must be 4–8 digits if entered.");
   if(!["taxable","nil-rated","exempt","non-gst"].includes(l.treatment))throw Error("Invalid tax treatment.");
   const q=decimal(l.quantity,3,100000000n),price=decimal(l.rate,2,10000000000n),discount=decimal(l.discount,2,10000000000n),rate=decimal(l.taxRate,2,10000n);
   if(q===0n)throw Error("Quantity must be positive.");
   if(l.treatment!=="taxable"&&rate!==0n)throw Error("Non-taxable lines must have a zero tax rate.");
   if(l.treatment==="taxable"&&rate===0n)throw Error("Select the actual zero-rate treatment instead of taxable.");
   const gross=divide(q*price,1000n);if(gross>100000000000n)throw Error("Line value exceeds ₹100 crore worksheet limit.");if(discount>gross)throw Error("Discount exceeds line amount.");
   const discounted=gross-discount;
   const tax=l.inclusive?divide(discounted*rate,10000n+rate):divide(discounted*rate,10000n);
   const net=l.inclusive?discounted-tax:discounted;
   const cgst=mode==="inter-state"?0n:(tax+1n)/2n;
   const sgst=mode==="intra-state"?tax-cgst:0n;
   const utgst=mode==="intra-ut"?tax-cgst:0n;
   const igst=mode==="inter-state"?tax:0n;
   return {name:l.name.trim(),hsn:l.hsn.trim(),quantity:l.quantity,rate:money(price),discount:money(discount),taxRate:Number(rate)/100,treatment:l.treatment,inclusive:l.inclusive,net:money(net),cgst:money(cgst),sgst:money(sgst),utgst:money(utgst),igst:money(igst),tax:money(tax),total:money(net+tax)};
  }catch(e){throw Error("Line "+(i+1)+": "+(e instanceof Error?e.message:"Invalid line"));}
 });
 const fields=["net","cgst","sgst","utgst","igst","tax","total"] as const;
 const totals=Object.fromEntries(fields.map(k=>[k,result.reduce((sum,l)=>sum+Math.round(l[k]*100),0)/100])) as Record<typeof fields[number],number>;
 return {lines:result,totals};
}
export const emptyGstLine=():GstLine=>({name:"",hsn:"",quantity:"1",rate:"0",discount:"0",taxRate:"0",inclusive:false,treatment:"nil-rated"});
