// Owner planning only: never creates sales, expenses, payment or stock records.
export type ProfitPlan={fixedCosts:number;contributionPercent:number;targetProfit:number;plannedRevenue:number;openDays:number};
const money=(n:number)=>{if(!Number.isFinite(n)||n<0||n>1e10||Math.abs(n*100-Math.round(n*100))>0.001)throw Error("Enter non-negative money with up to two decimals.");return Math.round(n*100);};
const output=(n:number)=>n/100;
export function buildProfitPlan(p:ProfitPlan){
 const fixed=money(p.fixedCosts),target=money(p.targetProfit),revenue=money(p.plannedRevenue);
 if(!Number.isFinite(p.contributionPercent)||p.contributionPercent<=0||p.contributionPercent>100||Math.abs(p.contributionPercent*100-Math.round(p.contributionPercent*100))>0.00001)throw Error("Contribution margin must be greater than 0 and at most 100%, with up to two decimals.");
 if(!Number.isInteger(p.openDays)||p.openDays<1||p.openDays>366)throw Error("Enter 1–366 operating days.");
 const bps=BigInt(Math.round(p.contributionPercent*100)),den=10000n;
 const ceil=(n:bigint,d:bigint)=>(n+d-1n)/d;
 const be=ceil(BigInt(fixed)*den,bps),required=ceil(BigInt(fixed+target)*den,bps);
 const contribution=(BigInt(revenue)*bps)/den;
 const exact=(n:bigint)=>{if(n>BigInt(Number.MAX_SAFE_INTEGER)||n< -BigInt(Number.MAX_SAFE_INTEGER))throw Error("Calculated amount exceeds safe limit.");return output(Number(n));};
 return {breakEvenRevenue:exact(be),targetRevenue:exact(required),dailyTarget:exact(ceil(required,BigInt(p.openDays))),estimatedContribution:exact(contribution),estimatedProfit:exact(contribution-BigInt(fixed)),remainingRevenue:exact(required>BigInt(revenue)?required-BigInt(revenue):0n)};
}
