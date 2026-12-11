# Shop opening implementation follow-up
Scope: one Unified Android APK and one Windows installer; expanded GST sales and GSTR filings held. E-invoice and e-way bill remain requested, provider and authoritative tax data dependencies not resolved.
- Owner-scoped estimate history, immutable saved references, cancellation and revision; device-local only, no automatic cloud synchronization.
- Load linked catalogue estimates into existing POS only when the counter is idle, quoted current listed unit price is still valid, stock and floor checks pass, required serials available. No sale posting or stock reservation by estimate conversion; final checkout is still required. No automatic sale-to-estimate linkage.
- Add A5 print layout selection and 58/80 mm browser-print width constraints; physical print drivers need acceptance.
- Telegram monitor refreshes while visible and totals missing bills across reported source coverage; no auto retry of uncertain delivery and no fabricated delivery success.
- Blocked IndexedDB write rejects rather than hanging pending local queue save.
These changes are candidates only; no production data altered. Full backlog and live hardware/provider validation remain open.
