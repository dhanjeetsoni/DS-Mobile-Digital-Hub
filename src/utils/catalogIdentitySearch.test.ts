import { describe, expect, it } from "vitest";
import type { Product } from "../types";
import { normalizeCatalogSearch, searchCatalogProducts } from "./catalogIdentitySearch";

const items = [
  { name: "CI Product 001", sku: "CI-1" },
  { name: "CI Product 124", sku: "CI-124", units: [{ imei1: "123456789012345", imei2: "123456789012346" }] },
  { name: "CI Product 124", sku: "CI-124-B" },
];

describe("catalog product search", () => {
  it("ranks exact names and rejects mismatched model digits", () => {
    expect(searchCatalogProducts(items, " ci  product 124 ").map(p => p.sku)).toEqual(["CI-124", "CI-124-B"]);
    expect(searchCatalogProducts(items, "ci product")).toEqual(items);
  });

  it("prefers exact identifiers including a second IMEI", () => {
    expect(searchCatalogProducts(items, "CI-124")).toEqual([items[1], items[2]]);
    expect(searchCatalogProducts(items, "123456789012346")).toEqual([items[1]]);
    expect(searchCatalogProducts(items, "123456789012346", false)).toEqual([]);
    expect(searchCatalogProducts(items, "123456789012347")).toEqual([]);
  });

  it("matches names, brands, compatible models and recorded model numbers without AI", () => {
    const products = [
      { name: "Original Display", brand: "Nokia", compatibleModels: [], specifications: [{ label: "Model No.", value: "TA-1554" }] },
      { name: "Edge Guard", brand: "Super X", compatibleModels: ["Nokia TA-1554"] },
      { name: "Classic Phone", brand: "Nokia", compatibleModels: [] },
    ] as Product[];
    const examples = [
      { queries: ["Original Display", "ORIGINAL DISPLAY", "original display"], expected: [products[0]] },
      { queries: ["Nokia", "NOKIA", "nokia"], expected: products },
      { queries: ["Nokia TA-1554", "NOKIA TA-1554", "nOkIa ta-1554"], expected: [products[1], products[0]] },
    ];
    for (const { queries, expected } of examples) {
      for (const query of queries) {
        expect(normalizeCatalogSearch(query)).toBe(queries[0].toLowerCase());
        expect(searchCatalogProducts(products, query)).toEqual(expected);
      }
    }
  });
  it("finds the right brand and model through ordinary typing mistakes", () => {
    const glass = {name:"Premium Tempered Glass", brand:"Super X", compatibleModels:["Samsung Galaxy A55"]};
    const wrongModel = {...glass, compatibleModels:["Samsung Galaxy A54"]};
    const phone = {name:"Samsung Galaxy A55 5G", brand:"Samsung"};
    expect(searchCatalogProducts([wrongModel,glass,phone],"samsnug glaxy a 55 tempred glas")).toEqual([glass]);
    expect(searchCatalogProducts([wrongModel,glass,phone],"galxya A-55")).toContain(phone);
    expect(searchCatalogProducts([glass],"superx")).toEqual([glass]);
    expect(searchCatalogProducts([glass],"unrelated headset")).toEqual([]);
  });

  it("puts literal names ahead of similar spellings and finds products with extra or missing letters", () => {
    const near = {name:"Original Chargre"};
    const literal = {name:"Original Charger"};
    expect(searchCatalogProducts([near,literal],"original charger")).toEqual([literal,near]);
    expect(searchCatalogProducts([literal],"origgnl chargerr")).toEqual([literal]);
    expect(searchCatalogProducts([literal],"chargre")).toEqual([literal]);
  });

  it("keeps incomplete typos relevant without matching glass to a Classic phone", () => {
    const phone = {name:"QA Nokia Classic", brand:"QA Nokia"};
    const glass = {name:"QA Edge Guard", brand:"QA Glass", compatibleModels:["QA Nokia Classic"]};
    expect(searchCatalogProducts([phone,glass],"qA gLaSs")).toEqual([glass]);
    expect(searchCatalogProducts([{name:"Samsung Galaxy S24"}],"smasu s24")).toEqual([{name:"Samsung Galaxy S24"}]);
  });

  it("matches model spacing and SKU separators while preserving variant digits", () => {
    const a55 = {name:"Tempered Glass", sku:"AB-0042", compatibleModels:["Samsung A-55", "Oppo Reno 12"]};
    const a550 = {...a55, sku:"AB-0043", compatibleModels:["Samsung A550"]};
    expect(searchCatalogProducts([a550,a55],"ab 0042")).toEqual([a55]);
    expect(searchCatalogProducts([a550,a55],"Samsung A55")).toEqual([a55]);
    expect(searchCatalogProducts([a550,a55],"Samsung A 550")).toEqual([a550]);
    expect(searchCatalogProducts([a55],"Samsung Reno 12")).toEqual([]);
    expect(searchCatalogProducts([a55],"ab 0043")).toEqual([]);
    expect(searchCatalogProducts([{name:"Samsung A5 5G"}],"a55")).toEqual([]);
    expect(searchCatalogProducts([{name:"Samsung A550",sku:"SKU-A550"}],"A55")).toEqual([]);
    expect(searchCatalogProducts([{name:"Samsung A550",sku:"SKU-A550"}],"A 550")).toHaveLength(1);
  });
});
