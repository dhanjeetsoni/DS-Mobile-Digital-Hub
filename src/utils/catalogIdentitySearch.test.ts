import { describe, expect, it } from "vitest";
import type { Product } from "../types";
import { createCatalogProductMatcher, normalizeCatalogSearch, rankCatalogSearchMatches } from "./catalogIdentitySearch";

const items = [
  { name: "CI Product 001", sku: "CI-1" },
  { name: "CI Product 124", sku: "CI-124", units: [{ imei1: "123456789012345", imei2: "123456789012346" }] },
  { name: "CI Product 124", sku: "CI-124-B" },
];

describe("catalog product search", () => {
  it("ranks exact names and keeps the other matches", () => {
    expect(rankCatalogSearchMatches(items, " ci  product 124 ").map(p => p.sku)).toEqual(["CI-124", "CI-124-B", "CI-1"]);
    expect(rankCatalogSearchMatches(items, "ci product")).toEqual(items);
  });

  it("prefers exact identifiers including a second IMEI", () => {
    expect(rankCatalogSearchMatches(items, "CI-124")).toEqual([items[1], items[0], items[2]]);
    expect(rankCatalogSearchMatches(items, "123456789012346")[0]).toBe(items[1]);
  });

  it("matches names, brands, compatible models and recorded model numbers without AI", () => {
    const products = [
      { name: "Original Display", brand: "Nokia", compatibleModels: [], specifications: [{ label: "Model No.", value: "TA-1554" }] },
      { name: "Edge Guard", brand: "Super X", compatibleModels: ["Nokia TA-1554"] },
      { name: "Classic Phone", brand: "Nokia", compatibleModels: [] },
    ] as Product[];
    const search = (query: string) => products.filter(p => createCatalogProductMatcher(query)(p));
    const examples = [
      { queries: ["Original Display", "ORIGINAL DISPLAY", "original display"], expected: [products[0]] },
      { queries: ["Nokia", "NOKIA", "nokia"], expected: products },
      { queries: ["Nokia TA-1554", "NOKIA TA-1554", "nOkIa ta-1554"], expected: products.slice(0, 2) },
    ];
    for (const { queries, expected } of examples) {
      for (const query of queries) {
        expect(normalizeCatalogSearch(query)).toBe(queries[0].toLowerCase());
        expect(rankCatalogSearchMatches(search(query), query)).toEqual(expected);
      }
    }
  });
});
