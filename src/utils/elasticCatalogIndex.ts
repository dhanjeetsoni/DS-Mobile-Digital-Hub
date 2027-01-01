// Local inverted index for the catalog. No network, external service, API key,
// or persistent copy of identifiers is required. The final catalog scorer
// still verifies every candidate, including exact model digits and sizes.
import { createNaturalCandidatePlan, type prepareNaturalText } from "./naturalSearch";

type PreparedText = ReturnType<typeof prepareNaturalText>;
export interface CatalogIndexRow {
  name: string;
  text: PreparedText;
  details: PreparedText | null;
  models: readonly {name: string; text: PreparedText}[];
  identifiers: readonly string[];
  deviceIds: readonly string[];
}

type Postings = Map<string, number[]>;
function append(index: Postings, key: string, row: number) {
  if (!key) return;
  const posting = index.get(key);
  if (!posting) index.set(key, [row]);
  else if (posting[posting.length - 1] !== row) posting.push(row);
}

// Identifiers preserve punctuation after the catalog's existing normalization.
// Use character n-grams solely to narrow substring lookup. Verification in the
// ranker prevents matching a different model number or decimal size.
function addIdentifier(index: Postings, code: string, row: number) {
  for (let size = 1; size <= Math.min(3, code.length); size++) {
    for (let start = 0; start + size <= code.length; start++) {
      append(index, code.slice(start, start + size), row);
    }
  }
}

function identifierCandidates(index: Postings, query: string): readonly number[] {
  if (!query) return [];
  const size = Math.min(3, query.length);
  let shortest: readonly number[] | undefined;
  for (let start = 0; start + size <= query.length; start++) {
    const posting = index.get(query.slice(start, start + size));
    if (!posting) return [];
    if (!shortest || posting.length < shortest.length) shortest = posting;
  }
  return shortest ?? [];
}

function intersection(a: Set<number>, b: Set<number>): Set<number> {
  const small = a.size <= b.size ? a : b;
  const large = a.size <= b.size ? b : a;
  return new Set([...small].filter(row => large.has(row)));
}

export function createElasticCatalogIndex(rows: readonly CatalogIndexRow[]) {
  const exact: Postings = new Map();
  const terms: Postings = new Map();
  const publicCodes: Postings = new Map();
  // Device identifiers have an entirely separate lookup path. It is
  // initialized only for a search with the caller's includeDevices flag.
  let deviceCodes: Postings | undefined;
  const addText = (text: PreparedText, row: number) => {
    for (const word of text.words) append(terms, word, row);
    for (const word of text.combined) append(terms, word, row);
  };
  rows.forEach((row, i) => {
    append(exact, row.name, i);
    addText(row.text, i);
    if (row.details) addText(row.details, i);
    for (const model of row.models) {
      append(exact, model.name, i);
      addText(model.text, i);
    }
    for (const code of row.identifiers) addIdentifier(publicCodes, code, i);
  });

  type Anchor = ReturnType<typeof createNaturalCandidatePlan>[number];
  let lexicon: string[] | undefined;
  let numericTerms: Map<string, string[]> | undefined;
  function lookup(anchor: Anchor) {
    const hits = new Set<number>();
    const add = (word: string) => {
      for (const row of terms.get(word) ?? []) hits.add(row);
    };
    for (const word of anchor.exactTerms) add(word);
    if (anchor.mode === "exact") return hits;
    if (anchor.mode === "digits") {
      if (!numericTerms) {
        numericTerms = new Map();
        for (const word of terms.keys()) {
          for (const digits of new Set(word.match(/\d+/g) ?? [])) {
            const words = numericTerms.get(digits);
            if (words) words.push(word);
            else numericTerms.set(digits, [word]);
          }
        }
      }
      for (const word of numericTerms.get(anchor.term) ?? []) {
        if (anchor.matches(word)) add(word);
      }
      return hits;
    }
    if (anchor.mode === "prefix") {
      const words = lexicon ??= [...terms.keys()].sort();
      // Binary-search the first term with this model prefix, then verify
      // the numeric boundary. This avoids scanning the whole vocabulary.
      let low = 0, high = words.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (words[mid] < anchor.term) low = mid + 1;
        else high = mid;
      }
      for (; low < words.length && words[low].startsWith(anchor.term); low++) {
        if (anchor.matches(words[low])) add(words[low]);
      }
      return hits;
    }
    for (const [word, posting] of terms) {
      if (anchor.matches(word)) for (const row of posting) hits.add(row);
    }
    return hits;
  }
  function anchorOrder(a: Anchor, b: Anchor) {
    // Numeric model/size terms usually narrow a search more than brand names.
    // Among similar terms prefer rarer exact terms and then longer words.
    return Number(/\d/.test(b.term)) - Number(/\d/.test(a.term)) ||
      (terms.get(a.term)?.length ?? 0) - (terms.get(b.term)?.length ?? 0) ||
      b.term.length - a.term.length;
  }

  return {
    candidates(query: string, code: string, includeDevices: boolean, related: boolean): number[] {
      // Use a conservative superset of possible matching rows. For ordinary
      // multi-word queries intersect two mandatory anchors; on the related
      // path at most one descriptive token can be missing, so either of two
      // optional anchors is sufficient. Never mix or relax model digits
      // during final scoring.
      const plan = createNaturalCandidatePlan(query, {related, wireGaugeUnits:true});
      const required = plan.filter(anchor => anchor.required).sort(anchorOrder);
      let hits = new Set<number>();
      if (required.length) {
        hits = lookup(required[0]);
        if (hits.size && required.length > 1 && hits.size > 64) {
          hits = intersection(hits, lookup(required[1]));
        }
      } else if (plan.length) {
        const optional = [...plan].sort(anchorOrder);
        hits = lookup(optional[0]);
        if (optional.length > 1) for (const row of lookup(optional[1])) hits.add(row);
      }
      for (const row of exact.get(query) ?? []) hits.add(row);
      for (const row of identifierCandidates(publicCodes, code)) hits.add(row);
      if (includeDevices && code) {
        if (!deviceCodes) {
          deviceCodes = new Map();
          const index = deviceCodes;
          rows.forEach((row, i) => {
            for (const identifier of row.deviceIds) addIdentifier(index, identifier, i);
          });
        }
        for (const row of identifierCandidates(deviceCodes, code)) hits.add(row);
      }
      // Preserve stable order for equally relevant products.
      return [...hits].sort((a,b) => a-b);
    },
  };
}
