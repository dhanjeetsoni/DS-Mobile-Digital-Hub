import {describe,it,expect} from "vitest";
import {buildProfitPlan,type ProfitPlan} from "./profitPlanning";
const plan:ProfitPlan={fixedCosts:30000,contributionPercent:20,targetProfit:20000,plannedRevenue:200000,openDays:25};
describe("owner break-even planning",()=>{
 it("separates break-even, profit target and daily target",()=>expect(buildProfitPlan(plan)).toEqual({breakEvenRevenue:150000,targetRevenue:250000,dailyTarget:10000,estimatedContribution:40000,estimatedProfit:10000,remainingRevenue:50000}));
 it("rounds required revenue upward instead of overstating contribution",()=>{const x=buildProfitPlan({fixedCosts:0.01,contributionPercent:3,targetProfit:0,plannedRevenue:0.33,openDays:1});expect(x.breakEvenRevenue).toBe(0.34);expect(x.estimatedProfit).toBe(-0.01);});
 it("never counts loss as a positive profit or asks for revenue beyond the target",()=>{expect(buildProfitPlan({...plan,plannedRevenue:0}).estimatedProfit).toBe(-30000);expect(buildProfitPlan({...plan,plannedRevenue:300000}).remainingRevenue).toBe(0);});
 it("rejects invalid assumptions",()=>{for(const patch of [{contributionPercent:0},{contributionPercent:101},{fixedCosts:-1},{openDays:0},{openDays:1.5},{plannedRevenue:NaN},{targetProfit:0.001}])expect(()=>buildProfitPlan({...plan,...patch})).toThrow();});
});
