import { describe, expect, it } from "vitest";
import { createElasticCatalogIndex, type CatalogIndexRow } from "./elasticCatalogIndex";
import { createCatalogSearch } from "./catalogIdentitySearch";
import { createPreparedNaturalScorer, prepareNaturalText } from "./naturalSearch";

const row = (name: string, identifiers: string[] = [], deviceIds: string[] = []): CatalogIndexRow => ({
  name: name.toLowerCase(), text: prepareNaturalText(name), details: null,
  models: [], identifiers, deviceIds,
});

describe("offline elastic catalog index", () => {
  it("selects a small candidate set in a 10,000-product catalog", () => {
    const rows = Array.from({length:10_000}, (_,i) => row("Catalog model M" + String(i).padStart(5,"0")));
    const index = createElasticCatalogIndex(rows);
    const candidates = index.candidates("m07893", "m07893", false, false);
    expect(candidates).toEqual([7893]);
    const products = rows.map((entry,i) => ({name:entry.name, stock:i % 5}));
    const search = createCatalogSearch(products);
    expect(search("m07893",false).products).toEqual([products[7893]]);
    expect(search("m07894",false).products).toEqual([products[7894]]);
    expect(search("m078930",false).products).toEqual([]);
  });

  it("keeps candidate selection conservative across strict and related queries", () => {
    const texts = [
      "Samsung Galaxy A55 tempered glass", "Samsung Galaxy A550",
      "Original Charger", "Heavy 0.75 sq.mm Copper Wire", "Cable 0.075 mm",
      "OnePlus USB-C Adapter", "WhiteLine Heavy Wire", "White Line cable",
      "Realme Narzo 50 Pro blue case", "Motorola 5G black phone",
      "Premium iPhone 14 cover", "Redmi 13 Pro blue", "Apple iPhone 15 premium",
      "\u0915\u0935\u0930 \u0917\u094d\u0932\u093e\u0938", "\u091a\u093e\u0930\u094d\u091c\u0930", "Model 123", "SKU-A5-5G",
    ];
    const rows = texts.map(text => row(text));
    const index = createElasticCatalogIndex(rows);
    const queries = [
      "samsnug a 55 tempred glas", "samsung a5", "samsung a55 extra",
      "galaxy a550", "charjer", "\u091a\u093e\u0930\u094d\u091c\u0930", "charger", "0 75 mm copper",
      ".75 taar", "\u0966.\u096d\u096b \u0924\u093e\u0930", "0.075 mm", "white lnie cabel", "whiteline", "white line",
      "1+ usb c adaptor", "realmi neela", "realme narzo bonus", "motorola kala 5g",
      "iphone 14 case", "redmi 13 pro unrelated", "model123", "5g", "\u0915\u0935\u0930 \u0917\u094d\u0932\u093e\u0938",
      "apple iphon 15", "sam", "original", "qwerty unrelated xyz",
    ];
    for (const query of queries) for (const related of [false,true]) {
      const candidates = new Set(index.candidates(query.toLowerCase(), query.toLowerCase().replace(/[\s-]/g,""), false, related));
      const score = createPreparedNaturalScorer(query,{related,wireGaugeUnits:true});
      for (const [i, entry] of rows.entries()) {
        if (score(entry.text)) expect(candidates.has(i), query + " (related=" + related + ") missed row " + i).toBe(true);
      }
    }
  });

  it("uses code n-grams only for retrieval, then verifies the entire identifier", () => {
    const match = {name:"Device A", barcode:"ABCD12345", units:[{serialNo:"PRIVATE-X7"}]};
    const collision = {name:"Device B", barcode:"BCD12345-ABC"};
    const wrong = {name:"Device C", barcode:"ABCD12346"};
    const search = createCatalogSearch([collision, wrong, match]);
    expect(search("ABCD12345",false).products).toEqual([match]);
    expect(search("CD1234",false).products).toEqual([]); // incomplete model digits cannot match longer codes
    expect(search("1234",false).products).toEqual([collision,wrong,match]);
    expect(search("PRIVATE-X7",true).products).toEqual([match]);
    expect(search("PRIVATE-X7",false).products).toEqual([]);
  });

  it("searches Hindi accessory terms and structured screen sizes without relaxing digits", () => {
    const charger = {name:"Original Fast Charger"};
    const cover = {name:"Premium Back Case", compatibleModels:["Samsung A55"]};
    const glass = {name:"Universal Tempered Glass", screenSizeInches:6.7};
    const smaller = {name:"Small Tempered Glass", screenSizeInches:6.5};
    const search = createCatalogSearch([charger, cover, glass, smaller]);
    expect(search("\u091a\u093e\u0930\u094d\u091c\u0930").products).toEqual([charger]);
    expect(search("Samsung A55 \u0915\u0935\u0930").products).toEqual([cover]);
    expect(search("6.7 \u0917\u094d\u0932\u093e\u0938").products).toEqual([glass]);
    expect(search("6.6 glass").products).toEqual([]);
    expect(search("Samsung A54 \u0915\u0935\u0930").products).toEqual([]);
  });

  it("rebuilds for changed catalog snapshots instead of retaining stale products", () => {
    const oldProduct = {name:"Samsung Galaxy A55", stock:4};
    const newProduct = {name:"Samsung Galaxy A56", stock:0};
    const previous = createCatalogSearch([oldProduct]);
    const current = createCatalogSearch([newProduct]);
    expect(previous("Samsung A55").products).toEqual([oldProduct]);
    expect(current("Samsung A55").products).toEqual([]);
    expect(current("Samsung A56").products).toEqual([newProduct]);
    expect(current("").products).toEqual([newProduct]);
  });
});
