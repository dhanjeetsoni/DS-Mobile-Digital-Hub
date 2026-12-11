import {expect,it} from "vitest";
import {glassPrice,importedGlassName,printedPhoneModels} from "./glassStock";

it("keeps Standard and Premium prices independent and rejects fractional paise",()=>{
  expect(glassPrice({standard:99.5,premium:149},"standard")).toBe(99.5);
  expect(glassPrice({standard:99.5,premium:149},"premium")).toBe(149);
  expect(glassPrice({standard:99.501},"standard")).toBeNull();
  expect(glassPrice({},"premium")).toBeNull();
});

it("recognizes complete package labels without guessing a model or a variant",()=>{
  expect(printedPhoneModels("TEMPERED GLASS\nSamsung Galaxy A54 5G")).toEqual(["Samsung Galaxy A54 5G"]);
  expect(printedPhoneModels("A54 glass")).toEqual([]);
  expect(printedPhoneModels("Vivo Y20G protection")).toEqual(["Vivo Y20G"]);
  expect(printedPhoneModels("Vivo Y20 Pro protection")).toEqual([]);
});

it("keeps selected grades distinct when creating bill-imported products",()=>{
  expect(importedGlassName("Glass Samsung Galaxy A54 5G","premium")).toBe("Tempered Glass · Samsung Galaxy A54 5G · Premium");
  expect(importedGlassName("Unlisted phone screen guard · Premium","standard")).toBe("Unlisted phone screen guard · Standard");
});
