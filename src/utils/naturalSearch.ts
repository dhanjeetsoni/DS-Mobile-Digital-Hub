// Step 6.3 — Micro-AI Helpers: "natural-language-ish" search matching.
//
// Deliberately NOT a Gemini/network call. Search boxes need this on every
// keystroke, and the plan itself is explicit that these small helpers must
// feel invisible/seamless — "AI processing ho raha hai" jaisa clunky wait
// nahi lagna chahiye. A network round-trip per character would be the exact
// opposite of that. Instead this expands whatever the staff/customer typed
// into every catalog-language word it could plausibly mean, so a common
// Hindi/Hinglish colour word still matches an English product name already
// in the catalog — this is the plan's own worked example: typing "wo laal
// wala glass" should still find a "Red Tempered Glass" listing.
//
// Scope kept honest and narrow: only well-known, unambiguous everyday
// colour words that customers actually use to describe a phone case/glass
// at the counter. Not a translation engine, and deliberately does not guess
// at product-type slang (a wrong guess there would return bad matches,
// which is worse than no help at all).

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
  kabel: ["cable"], kebal: ["cable"],
  charjer: ["charger"], chrger: ["charger"],
  glas: ["glass"], temper: ["tempered"],
  kavar: ["cover"], cowar: ["cover"],
  hedfone: ["earphone", "headphone"],
  betri: ["battery"], bettery: ["battery"],
  desplay: ["display", "folder"], disply: ["display"],
};

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 99;
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array(n + 1).fill(0).map((_, i) => i);

  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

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
    (COLOR_SYNONYMS[w] || []).forEach((s) => terms.add(s));
    (COMMON_TYPOS[w] || []).forEach((s) => terms.add(s));
  });
  return Array.from(terms);
}

// Require all meaningful terms; do not fuzzy-match model numbers.
const FILLER=new Set(["wo","woh","ye","yeh","wala","wali","wale","ka","ki","ke","the","a","an","for","please","mujhe","chahiye"]);
const tokenize=(s:string)=>s.toLowerCase().trim().split(/[\s,()\-_/]+/).filter(Boolean);
export function createNaturalMatcher(query:string):(haystack:string)=>boolean {
 const q=query.toLowerCase().trim();if(!q)return ()=>true;
 const raw=tokenize(q), meaningful=raw.filter(t=>!FILLER.has(t));
 const terms=(meaningful.length?meaningful:raw).map(t=>({t,aliases:expandSearchTerms(t)}));
 return (haystack:string)=>{
  const hay=(haystack||"").toLowerCase(),words=tokenize(hay);
  return terms.every(({t,aliases})=>{
   if(/\d/.test(t))return aliases.some(a=>a!==t&&words.includes(a))||words.some(w=>w===t||(!/\d/.test(t[0])&&w.startsWith(t)&&!/^\d/.test(w.slice(t.length))));
   if(aliases.some(a=>hay.includes(a)))return true;
   return /^[a-z]{4,}$/.test(t)&&words.some(w=>/^[a-z]+$/.test(w)&&Math.abs(w.length-t.length)<=1&&editDistance(t,w)<=1);
  });
 };
}
let lastQuery:string|undefined;
let lastMatcher:(haystack:string)=>boolean=()=>true;
export function naturalMatch(haystack:string,query:string):boolean {
 if(lastQuery!==query){lastQuery=query;lastMatcher=createNaturalMatcher(query);}
 return lastMatcher(haystack);
}
