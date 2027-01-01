// Instant local search for product names, models and common Hinglish terms.

const COLOR_SYNONYMS: Record<string, string[]> = {
  laal: ["red"], lal: ["red"], red: ["laal", "lal"],
  kala: ["black"], kaala: ["black"], kaali: ["black"], black: ["kala", "kaala", "kaali"],
  safed: ["white"], safaid: ["white"], white: ["safed", "safaid"],
  neela: ["blue"], nila: ["blue"], neel: ["blue"], blue: ["neela", "nila"],
  hara: ["green"], harra: ["green"], hari: ["green"], green: ["hara", "harra", "hari"],
  peela: ["yellow"], pila: ["yellow"], yellow: ["peela", "pila"],
  gulabi: ["pink"], pink: ["gulabi"],
  sunehra: ["gold", "golden"], sunhera: ["gold", "golden"], golden: ["sunehra", "sunhera"], gold: ["sunehra", "sunhera"],
  chandi: ["silver"], chaandi: ["silver"], silver: ["chandi", "chaandi"],
  bhoora: ["brown"], bhura: ["brown"], brown: ["bhoora", "bhura"],
  naarangi: ["orange"], narangi: ["orange"], orange: ["naarangi", "narangi"],
  baingani: ["purple"], purple: ["baingani"],
  sunahara: ["gold", "golden"],
};

const HINDI_WIRE = "\u0924\u093e\u0930";

// Phase 8: Mobile brand & accessory common phonetic misspellings & typo expansions
const COMMON_TYPOS: Record<string, string[]> = {
  reelme: ["realme"], relme: ["realme"], realmi: ["realme"], rlme: ["realme"],
  iphon: ["iphone"], ifone: ["iphone"], aiphone: ["iphone"], iphn: ["iphone"],
  samsang: ["samsung"], samssung: ["samsung"], samsng: ["samsung"], smasung: ["samsung"],
  onepluss: ["oneplus"], "1plus": ["oneplus"], "one+": ["oneplus"],
  viwo: ["vivo"], vivi: ["vivo"], vvo: ["vivo"],
  oppo: ["opo"], opo: ["oppo"],
  redmee: ["redmi"], radmi: ["redmi"], ridmi: ["redmi"], xiaomi: ["redmi", "mi"], redmy: ["redmi"],
  motrola: ["motorola"], motorol: ["motorola"], moto: ["motorola"],
  infinx: ["infinix"], infnix: ["infinix"],
  techno: ["tecno"], tekno: ["tecno"],
  poco: ["poko"], poko: ["poco"],
  iqoo: ["ikoo", "icoo"], ikoo: ["iqoo"],
  kabel: ["cable", "wire"], kebal: ["cable", "wire"], cabel: ["cable", "wire"],
  wire: ["wires", "cable", "taar", "tar", HINDI_WIRE], wires: ["wire", "cable", "taar", HINDI_WIRE],
  cables: ["cable", "wire", "wires"],
  taar: ["wire", "wires", "cable", HINDI_WIRE], tar: ["wire", "cable", HINDI_WIRE], [HINDI_WIRE]: ["wire", "cable", "taar"],
  charjer: ["charger"], chrger: ["charger"],
  glas: ["glass"], temper: ["tempered"],
  kavar: ["cover"], cowar: ["cover"],
  hedfone: ["earphone", "headphone"],
  betri: ["battery"], bettery: ["battery"],
  desplay: ["display", "folder"], disply: ["display"],
  display: ["folder"], folder: ["display"],
  adaptor: ["adapter"], adapter: ["adaptor"],
  // Unicode escapes match actual Hindi user input without adding translated UI copy.
  charger: ["charjer", "\u091a\u093e\u0930\u094d\u091c\u0930"], "\u091a\u093e\u0930\u094d\u091c\u0930": ["charger"],
  cover: ["case", "backcover", "\u0915\u0935\u0930"], case: ["cover", "backcover"], backcover: ["cover", "case"], "\u0915\u0935\u0930": ["cover", "case", "backcover"],
  glass: ["glas", "\u0917\u094d\u0932\u093e\u0938"], "\u0917\u094d\u0932\u093e\u0938": ["glass"],
  tempered: ["temper", "\u091f\u0947\u092e\u094d\u092a\u0930\u094d\u0921"], "\u091f\u0947\u092e\u094d\u092a\u0930\u094d\u0921": ["tempered"],
  battery: ["betri", "\u092c\u0948\u091f\u0930\u0940"], "\u092c\u0948\u091f\u0930\u0940": ["battery"],
  cable: ["cables", "wire", "wires", "taar", HINDI_WIRE, "\u0915\u0947\u092c\u0932"], "\u0915\u0947\u092c\u0932": ["cable", "wire"],
  earphone: ["earphones", "\u0907\u092f\u0930\u092b\u094b\u0928"], earphones: ["earphone", "\u0907\u092f\u0930\u092b\u094b\u0928"], "\u0907\u092f\u0930\u092b\u094b\u0928": ["earphone", "earphones"],
};

// Expands one typed query into every term worth checking against a
// catalog string — the original words, colour-synonyms, typo expansions, and full phrase.
export function expandSearchTerms(query: string): string[] {
  const trimmed = query.toLowerCase().trim();
  const terms = new Set<string>();
  if (!trimmed) return [];
  terms.add(trimmed);
  trimmed.split(/\s+/).forEach((w) => {
    if (!w) return;
    terms.add(w);
    if (Object.hasOwn(COLOR_SYNONYMS, w)) COLOR_SYNONYMS[w].forEach(s => terms.add(s));
    if (Object.hasOwn(COMMON_TYPOS, w)) COMMON_TYPOS[w].forEach(s => terms.add(s));
  });
  return Array.from(terms);
}

// All meaningful words must match. Preserve model digits and allow the
// spelling of names and brands to vary in the typed query.
const FILLER = new Set(["wo", "woh", "ye", "yeh", "wala", "wali", "wale", "ka", "ki", "ke", "the", "a", "an", "for", "please", "mujhe", "chahiye"]);
const ALPHA = /^[a-z]+$/;
const HAS_DIGIT = /\d/;
const DECIMAL = /^\d+\.\d+$/;

export function normalizeSearchNumbers(value: string): string {
  return value.replace(/[\u0966-\u096f]/g, digit => String(digit.charCodeAt(0) - 0x0966))
    .replace(/(?<![\p{L}\p{N}])0\s+(?=\d{2}(?!\d))/gu, "0.");
}

function tokenize(value: string): string[] {
  const words = normalizeSearchNumbers(value.normalize("NFKC").toLowerCase())
    .replace(/\b(?:1|one)\s*\+/g, "oneplus")
    .replace(/\b(?:usb|type?)[\s\p{Pd}]+c\b/gu, "usbc")
    .replace(/\btypec\b/g, "usbc")
    .replace(/\bmicro[\s\p{Pd}]+usb\b/gu, "microusb")
    .replace(/(?<![\d.,])(?:\d+\s*[.·]\s*\d+|\d+,\d+|(?<![\p{L}\p{N}])\.\d+)/gu, size => {
      const [whole, fraction] = size.replace(/\s+/g, "").split(/[.,·]/);
      const integer = whole.replace(/^0+(?=\d)/, "") || "0";
      return ` ${integer}.${fraction.replace(/0+$/, "") || "0"} `;
    })
    .replace(/\b(?:sq[.\s]*mm(?:\^?2)?|square\s+mm|mm\^?2)\b/g, "sqmm")
    .match(/\d+\.\d+|[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return words.flatMap((word, i) => {
    // S 24, A-55 and TA 1554 refer to the same model codes as S24, A55 and TA1554.
    const next = words[i + 1] ?? "";
    if (/^[a-z]{1,2}$/.test(word) && /^\d/.test(next) && !DECIMAL.test(next)) return [word + next];
    if (/^\d/.test(word) && !DECIMAL.test(word) && /^[a-z]{1,2}$/.test(words[i - 1] ?? "")) return [];
    return [word];
  });
}

// Optimal string alignment with a bounded number of edits. Swapping adjacent
// letters counts as one edit, as with a dropped, added or wrong letter.
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let beforePrevious = previous.slice();
  let current = previous.slice();
  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    let minimum = i;
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
      }
      minimum = Math.min(minimum, current[j]);
    }
    if (minimum > limit) return limit + 1;
    [beforePrevious, previous, current] = [previous, current, beforePrevious];
  }
  return previous[b.length];
}

function wordScore(term: string, aliases: readonly string[], word: string): number {
  if (word === term) return 100;
  if (aliases.includes(word)) return 86;
  if (DECIMAL.test(term)) return 0;
  if (DECIMAL.test(word)) return /^\d+$/.test(term) && word.startsWith(term + ".") ? 84 : 0;
  if (HAS_DIGIT.test(term)) {
    if (/^\d+$/.test(term)) return word.match(/\d+/g)?.includes(term) ? 88 : 0;
    return word.startsWith(term) && !HAS_DIGIT.test(word[term.length] ?? "") ? 90 : 0;
  }
  if (word.startsWith(term)) return 92;
  if (term.length >= 4 && word.includes(term)) return 76;
  if (term.length < 4 || term.length > 24 || !ALPHA.test(term) || !ALPHA.test(word)) return 0;
  const limit = term.length >= 6 && term[0] === word[0] ? 2 : 1;
  const distance = editDistance(term, word, limit);
  if (distance <= limit) return distance === 1 ? 68 : 57;
  // Keep a useful result while the customer is still typing the word.
  if (term.length >= 5 && term[0] === word[0] && word.length > term.length &&
      editDistance(term, word.slice(0, term.length), 1) <= 1) return 62;
  return 0;
}

export function prepareNaturalText(haystack: string) {
  const words = tokenize(haystack);
  const combined = words.flatMap((word, i) => {
    const next = words[i + 1];
    return next && !(HAS_DIGIT.test(word) && HAS_DIGIT.test(next)) ? [word + next] : [];
  });
  return { words, combined };
}

type NaturalOptions = { wireGaugeUnits?: boolean; related?: boolean };

// The ranker and the inverted-index candidate selector share a query plan.
// The selector is allowed to over-include, but must never discard a row
// that the final, field-aware scorer could accept.
function prepareNaturalQuery(query: string, options: NaturalOptions) {
  const tokens = tokenize(query);
  const meaningful = tokens.filter(term => !FILLER.has(term));
  const queryWords = meaningful.length ? meaningful : tokens;
  const matchBothUnits = options.wireGaugeUnits && queryWords.some(term => DECIMAL.test(term));
  const allowMissingWord = Boolean(options.related && new Set(queryWords).size >= 3);
  const terms = queryWords.map((term, index) => {
    const aliases = expandSearchTerms(term).filter(alias => alias !== term);
    if (matchBothUnits && term === "mm") aliases.push("sqmm");
    if (matchBothUnits && term === "sqmm") aliases.push("mm");
    const modelPrefix = Boolean(options.related && index === queryWords.length - 1 && /^[a-z]{1,3}\d$/.test(term));
    return {term, aliases, modelPrefix};
  });
  return {queryWords, terms, allowMissingWord};
}

function plannedWordScore(term: string, aliases: readonly string[], modelPrefix: boolean, word: string) {
  const score = wordScore(term, aliases, word);
  return score || (modelPrefix && word.startsWith(term) && /\d/.test(word[term.length] ?? "") ? 55 : 0);
}

export function createNaturalCandidatePlan(query: string, options: NaturalOptions = {}) {
  const {queryWords, terms, allowMissingWord} = prepareNaturalQuery(query, options);
  return terms.map(({term, aliases, modelPrefix}, index) => {
    const joined = [
      index > 0 ? queryWords[index - 1] + term : "",
      index + 1 < queryWords.length ? term + queryWords[index + 1] : "",
    ].filter(Boolean);
    return {
      term,
      // Digit-bearing queries can use exact/prefix/numeric postings without
      // enumerating fuzzy text; none of these modes changes final ranking.
      mode: DECIMAL.test(term) ? "exact" as const : /^\d+$/.test(term) ? "digits" as const
        : HAS_DIGIT.test(term) ? "prefix" as const : "fuzzy" as const,
      exactTerms: [term, ...aliases, ...joined],
      required: !allowMissingWord || term.length < 4 || !ALPHA.test(term),
      matches(word: string) {
        return Boolean(plannedWordScore(term, aliases, modelPrefix, word) ||
          joined.some(join => join === word ||
            (ALPHA.test(term) && ALPHA.test(join) && join.length >= 6 && wordScore(join, [], word))));
      },
    };
  });
}

export function createPreparedNaturalScorer(query: string, options: NaturalOptions = {}) {
  const {queryWords, terms: plan, allowMissingWord} = prepareNaturalQuery(query, options);
  const terms = plan.map(term => ({...term, scores: new Map<string, number>()}));
  if (!terms.length) return () => query.trim() ? 0 : 1;

  return ({words,combined}: ReturnType<typeof prepareNaturalText>) => {
    if (!words.length) return 0;
    let weakest = 100;
    let total = 0;
    let missing = 0;
    for (const [i, {term, aliases, modelPrefix, scores}] of terms.entries()) {
      let best = 0;
      for (const word of words) {
        let score = scores.get(word);
        if (score === undefined) {
          score = plannedWordScore(term, aliases, modelPrefix, word);
          if (scores.size < 4096) scores.set(word, score);
        }
        best = Math.max(best, score);
        if (best === 100) break;
      }
      if (best < 95 && (combined.includes(term) ||
          (i > 0 && words.includes(queryWords[i - 1] + term)) ||
          (i + 1 < queryWords.length && words.includes(term + queryWords[i + 1])))) best = 95;
      if (!best && ALPHA.test(term)) {
        for (const adjacent of [i - 1, i + 1]) {
          const neighbor = queryWords[adjacent] ?? "";
          if (!ALPHA.test(neighbor)) continue;
          const joined = adjacent < i ? neighbor + term : term + neighbor;
          if (joined.length < 6) continue;
          for (const word of words) best = Math.max(best, Math.min(68, wordScore(joined, [], word)));
        }
      }
      if (!best) {
        // All digits stay mandatory. One extra descriptive word is only
        // ignored in the separately labelled suggestion path.
        if (!allowMissingWord || missing || term.length < 4 || !ALPHA.test(term)) return 0;
        missing++;
        continue;
      }
      weakest = Math.min(weakest, best);
      total += best;
    }
    // A fully literal match outranks any match which requires a typo.
    return weakest * 1000 + Math.round(total / (terms.length - missing)) - missing * 12_000;
  };
}

export function createNaturalScorer(query: string, matchWireGaugeUnits = false): (haystack: string) => number {
  const score = createPreparedNaturalScorer(query, {wireGaugeUnits:matchWireGaugeUnits});
  return text => score(prepareNaturalText(text || ""));
}

export function createNaturalMatcher(query: string): (haystack: string) => boolean {
  const score = createNaturalScorer(query);
  return haystack => score(haystack) > 0;
}

let lastQuery: string | undefined;
let lastMatcher = createNaturalMatcher("");
export function naturalMatch(haystack: string, query: string): boolean {
  if (lastQuery !== query) {
    lastQuery = query;
    lastMatcher = createNaturalMatcher(query);
  }
  return lastMatcher(haystack);
}
