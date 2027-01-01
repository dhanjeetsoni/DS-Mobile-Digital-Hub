# Offline elastic-style catalog search

The app uses a local in-memory inverted index, not a hosted Elasticsearch
cluster. Windows and Android share the same search implementation; no
new server, dependency, database migration or API credentials are needed.

The index is built lazily for the current visible catalog snapshot. It
contains token postings (names, brands, categories, specifications,
compatible models, screen-size fields), exact names/model names, numeric
term postings, and character n-grams for SKU/barcode lookup. Device
identifiers use a separate lazy index accessed only with the existing
includeDevices permission flag. Stock, confidential prices, notes and
supplier information are not copied into a new search store.

The search flow is:
1. Normalize the query (including Hindi digits, model spacing and units).
2. Select conservative candidate postings using exact, numeric, prefix,
   fuzzy or synonym matching. For multiple required terms, intersect
   selective postings; related suggestions keep the existing fallback.
3. Verify complete identifiers, full model numbers, decimal gauges and
   each compatible model independently in the existing field-aware ranker.
4. Retain exact identifier/name/model precedence, in-stock tie-breaking,
   the existing result order, filters and product thumbnails.

The shared `createCatalogSearch` function is used by billing, inventory
and workspace search in App.tsx. A new catalog snapshot creates a new
search instance, so synchronization does not require a separate reindex
job. A bounded query cache stays scoped to each instance and access flag.

The new aliases include common Hindi accessory terms and case/cover
wording, and recorded screen-size endpoints are searchable. A size
range is not claimed to be compatible with every arbitrary intermediate
size through text search; the dedicated compatibility workflow remains
unchanged.

Tests cover a 10,000-product selective lookup, conservative indexed
candidate selection, related queries, code n-gram collisions, private
identifiers, Hindi accessory terms and structured sizes, and refreshed
snapshots. Existing tests include 100,000 synthetic records, wire gauge
precision, and model-digit safety. Index construction adds an initial
cost and memory overhead; subsequent selective searches reuse the index.
