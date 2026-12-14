import {expect,it} from "vitest";
import {countValuation} from "./physicalCount";
import type {Product} from "../types";

it("does not turn the selling price or an unverified cost into a stock loss",()=>{
  expect(countValuation({purchasePrice:null,sellingPrice:100} as Product,-3)).toEqual({cost:null,variance:null});
  expect(countValuation({purchasePrice:14.50,pendingCost:true} as Product,-3)).toEqual({cost:null,variance:null});
  expect(countValuation({purchasePrice:14.50} as Product,-3)).toEqual({cost:14.50,variance:-43.50});
  expect(countValuation({purchasePrice:0} as Product,3)).toEqual({cost:0,variance:0});
});
