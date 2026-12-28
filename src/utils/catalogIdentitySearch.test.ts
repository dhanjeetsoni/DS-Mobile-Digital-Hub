import { describe, expect, it } from "vitest";
import type { Product } from "../types";
import { createCatalogSearch, normalizeCatalogSearch, searchCatalogProducts } from "./catalogIdentitySearch";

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

  it("finds a 0.75 mm wire through decimal, unit, Hinglish and brand typing variations", () => {
    const wire = {name:"WhiteLine 0.75MM Heavy Wire", brand:"WhiteLine", category:"Electronics"};
    const gaugeVariants = [
      {...wire, name:"2x0.75 sq mm Copper Cable"},
      {...wire, name:"Heavy Wire .75 mm²"},
      {...wire, name:"Heavy Wire 0,75 sq.mm"},
      {...wire, name:"Heavy Wire 0.750 SQMM"},
    ];
    const otherSizes = [
      {...wire, name:"WhiteLine 10.75MM Heavy Wire", sku:"WIRE-10.75MM"},
      {...wire, name:"WhiteLine 0.075MM Heavy Wire", sku:"WIRE-0.075MM"},
      {...wire, name:"WhiteLine 0.7501MM Heavy Wire", sku:"WIRE-0.7501MM"},
      {...wire, name:"WhiteLine 0.50 and 1.75 wire"},
    ];
    const items = [...otherSizes, wire, ...gaugeVariants];
    for (const query of ["0.75", ".75", "0,75", "0 75", "0.750", "0.75 taar", "\u0966.\u096d\u096b \u0924\u093e\u0930"]) {
      expect(new Set(searchCatalogProducts(items, query)), query).toEqual(new Set([wire, ...gaugeVariants]));
    }
    expect(searchCatalogProducts(items, "0.75 mm")[0]).toBe(wire);
    expect(searchCatalogProducts(items, "0.75 sq mm")).toContain(wire);
    expect(searchCatalogProducts(items, "0.75 square mm")).toContain(wire);
    expect(searchCatalogProducts([wire, ...otherSizes], "0.75 white lnie cabel")).toEqual([wire]);
    expect(searchCatalogProducts(items, "0")).toContain(wire);
    expect(searchCatalogProducts(items, "0.73")).toEqual([]);
    expect(searchCatalogProducts([wire, ...gaugeVariants], "75")).toEqual([]);
  });

  it("ranks sizes stored in specifications or SKUs behind direct catalog text", () => {
    const direct = {name:"0.75 mm copper wire"};
    const inSpecs = {name:"Copper Cable", specifications:[{label:"Size",value:"0.75 mm²"}]};
    const inSku = {name:"Copper Cable", sku:"WIRE-0.75MM"};
    const wrongSku = {...inSku, sku:"WIRE-10.75MM"};
    expect(searchCatalogProducts([wrongSku, inSpecs, inSku, direct], "0.75")).toEqual([direct, inSpecs, inSku]);
    expect(searchCatalogProducts([inSpecs], "0.75 copper cable")).toEqual([inSpecs]);
    expect(searchCatalogProducts([{name:"0.75 mm shim"}], "0.75 sqmm")).toEqual([]);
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

  it("finds USB-C across common connector spellings and puts available items first on a relevance tie", () => {
    const soldOut = {name:"Braided USB-C cable", stock:0};
    const available = {...soldOut, stock:8};
    const micro = {name:"Braided micro-USB cable", stock:5};
    const search = createCatalogSearch([soldOut,micro,available]);
    expect(search("braided type c cable").products).toEqual([available,soldOut]);
    expect(search("braided typ c cable").products).toEqual([available,soldOut]);
    expect(search("USB C cable").products).toEqual([available,soldOut]);
    expect(search("microusb cable").products).toEqual([micro]);
    expect(search("constructor").products).toEqual([]);
  });

  it("offers related catalog hits with a short model prefix or an extra word, while retaining complete sizes", () => {
    const phone = {name:"Samsung Galaxy A55"};
    const phoneVariant = {name:"Samsung Galaxy A550"};
    const wire = {name:"Copper Wire 0.75 MM"};
    const otherGauge = {name:"Copper Wire 0.075 MM"};
    const search = createCatalogSearch([phoneVariant, phone, otherGauge, wire]);
    expect(search("Samsung A5",true,true)).toEqual({products:[phoneVariant,phone],related:true});
    expect(search("Samsung A55",true,true)).toEqual({products:[phone],related:false});
    expect(search("Samsung A54 bonus",true,true).products).toEqual([]);
    expect(search("copper wire 0.75 premium",true,true)).toEqual({products:[wire],related:true});
    expect(search("copper wire 0.73 premium",true,true).products).toEqual([]);
  });

  it("keeps device identifiers private when switching between scoped searches", () => {
    const phone = {name:"Samsung phone", units:[{serialNo:"DEVICE-123-SECRET"}]};
    const search = createCatalogSearch([phone]);
    expect(search("DEVICE-123-SECRET").products).toEqual([phone]);
    expect(search("DEVICE-123-SECRET",false).products).toEqual([]);
  });
});
