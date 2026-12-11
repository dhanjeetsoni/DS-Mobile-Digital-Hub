import {validMoney} from "./counterValidation";
export type CostLine={name:string;qty:number;unitCost:number;weightGrams:number};
export type AllocationBasis="quantity"|"value"|"weight";
export function allocateLandedCost(lines:CostLine[],charges:number,basis:AllocationBasis){
 if(!lines.length||lines.length>100||!validMoney(charges)||charges>1e9||!["quantity","value","weight"].includes(basis))throw Error("Verify line count, additional cost and allocation basis.");
 const rows=lines.map((l,i)=>{
  if(!l.name.trim()||!Number.isSafeInteger(l.qty)||l.qty<1||l.qty>100000||!validMoney(l.unitCost)||l.unitCost>1e7||!Number.isSafeInteger(l.weightGrams)||l.weightGrams<0||l.weightGrams>1e9)throw Error("Verify item "+(i+1));
  const base=BigInt(Math.round(l.unitCost*100))*BigInt(l.qty);
  const weight=basis==="quantity"?BigInt(l.qty):basis==="value"?base:BigInt(l.weightGrams)*BigInt(l.qty);
  return {...l,base,weight,index:i};
 });
 const totalWeight=rows.reduce((s,l)=>s+l.weight,0n),extra=BigInt(Math.round(charges*100));
 if(totalWeight<=0n)throw Error("Allocation basis has no positive total.");
 if(basis==="weight"&&rows.some(l=>l.weight===0n))throw Error("Enter positive weight for every item.");
 const shares=rows.map(r=>({index:r.index,allocated:extra*r.weight/totalWeight,remainder:extra*r.weight%totalWeight}));
 const left=extra-shares.reduce((s,r)=>s+r.allocated,0n);
 const sorted=[...shares].sort((a,b)=>a.remainder===b.remainder?a.index-b.index:a.remainder>b.remainder?-1:1);
 for(let i=0;i<Number(left);i++)sorted[i].allocated++;
 const money=(v:bigint)=>{if(v>BigInt(Number.MAX_SAFE_INTEGER))throw Error("Total exceeds exact calculation limit.");return Number(v)/100;};
 const baseTotal=rows.reduce((s,r)=>s+r.base,0n);
 return {baseTotal:money(baseTotal),charges:money(extra),landedTotal:money(baseTotal+extra),lines:rows.map((r,i)=>{const a=shares[i].allocated,total=r.base+a,qty=BigInt(r.qty);return {name:r.name,qty:r.qty,base:money(r.base),allocated:money(a),landed:money(total),lowerUnitCost:money(total/qty),higherUnitCost:money(total/qty+1n),higherUnits:Number(total%qty)};})};
}
