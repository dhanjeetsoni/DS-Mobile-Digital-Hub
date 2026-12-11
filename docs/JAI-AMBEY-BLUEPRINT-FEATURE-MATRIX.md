# Jai Ambey blueprint — current acceptance inventory
Baseline b26a497e0fbf3dc0276b9ebe9c022f677d368b15 (PR 31 stacked on PR 30); candidate 3c9b65e7a09933d8f8ecfa0b4647e41418e30bec. The recursive tree contains 657 entries, not 657 audited files. This is a first pass over the supplied two-part 35-section specification using actual source samples, prior workflow jobs and identified gaps. Full line-by-line source/migration review is not claimed. V = verified for narrow automated scope only; I = implemented but not end-to-end verified; P = partial; M = missing or no implementation identified in inspected scope; B = broken gate; X = external dependency/physical verification. No entire broad module is certified merely because a route renders.

| Blueprint | Status | Evidence and next acceptance |
|---|---|---|
| 1 Navigation 12 sections | P | workspaceGroups.ts groups routes; mobile Lite/Pro, staff limited route tests; all operations and simplified desktop/mobile IA pending |
| 2 Dashboard | P | DailyReviewView/dayBusinessReview; new period comparison and capital review; clickable drilldowns, branch widgets and actual reconciliation pending |
| 2 Billing / transaction types | P | POS, purchase, return, exchange, repair, tax/discount, hold and payment guards; quotation/proforma/challan/order/invoice series/full document lifecycle not certified |
| 3 POS | V/P | Synthetic service cart, hold/resume, stock refresh and route acceptance; real sale, split, print, cashier closing pending |
| 4 Inventory | P | FIFO, stock guards, IMEI, catalog, pending verification; variants, reservations, warehouse and complete immutable movement ledger not certified |
| 5 Barcode/QR | I/X | BarcodeTagStudio, CameraScannerModal, stock audit; actual scanner/printer hardware pending |
| 6 Purchase | P | PurchasesView and atomic purchase review RPC, supplier ledger; landed cost, multi-delivery, purchase returns not certified |
| 7 AI invoice import | V/P | Private draft/duplicate/approval/rollback test source; JPEG/PNG/WebP, owner approval; real OCR, PDF, serialized IMEI and tax line support pending |
| 8 Parties / khata | P | CustomerDirectoryView, supplier ledger, payments, scoped links; credit limits, allocation, ageing and consent live test pending |
| 9 Accounting | P | Posted journal/statement/recovery and operational estimates; statutory completeness, reversals, period closing, depreciation and full double-entry audit pending |
| 10 Cash/bank | P | DailyGallaModal, BankStatementReview, finance ledger, payment evidence; provider reconciliation and verified settlement pending |
| 11 Expenses/assets | P | Shop/personal/other, recurring expense draft, drawings; fixed asset/depreciation lifecycle not certified |
| 12 GST / e-invoice | P/X | recordedTaxReview and invoice tax fields; CA-confirmed rules, IRP/GSTN credentials, genuine IRN/e-way bill and statutory filing pending |
| 13 Invoice design | P/X | InvoiceViewerModal, thermal service, standard invoice; full template editor and actual printers pending |
| 14 Returns/exchanges | P | Return integrity and cancellation tests; damaged/open-box disposition and tax/ledger reversal audit pending |
| 15 Branch/godown | M | no verified transfer/reservation workflow; do not infer from store_id scoping |
| 16 Staff/payroll | P | access, attendance, incentives, sessions; full payroll, leave, role matrix and physical tests pending |
| 17 Used mobiles | P | SecondHandKycModal, IMEI registry, buyback; inspection/refurbishment, ownership and GST lifecycle pending |
| 18 Repair | P | jobs, parts, progress and new payment capture PR31; real repair receipts, approval, appliances and warranty tests pending |
| 19 Cyber cafe | P | XeroxGrid, service rates, queue contract; real staff sale, commission/pass-through rules pending |
| 20 Telegram | V/P/X | previous outbox receipt evidence, contract tests; current confirmed sales from all sources and live retry delivery not verified |
| 21 WhatsApp/SMS | P/X | templates/provider readiness tests, manual paths; approved provider credentials, consent and actual delivery pending |
| 22 Store/customer portal | P | customer-portal and private links; full e-commerce checkout/stock allocation/delivery not certified |
| 23 AI business assistant | P | copilot and owner day review rules; live AI quality, forecasting and anomaly calibration pending |
| 24 Reports | P | report views, period comparison and CSV; complete financial/stock/staff filters, exports and drilldown pending |
| 25 Profitability | P | FIFO sale cost, margin/capital estimate; tax/reversal completeness, stock holding and break-even validation pending |
| 26 Goals | M | configurable sales/profit/collection goals not identified |
| 27 Recurrence | P | recurring expense drafts; scheduled recurring invoices and execution/idempotency history not certified |
| 28 Architecture | I | React/Vite/Tauri/Supabase, local storage; preserve rather than wholesale Electron/Capacitor rewrite |
| 29 Database | P | migrations and RPC guards; full normalized schema and history drift audit pending |
| 30 Sync | V/P/X | synthetic two-client/stock refresh and replay tests; real concurrent authenticated device sale/reconnect/oversell tests pending |
| 31 Security | P | RLS/session/security test source, owner-only draft RPC; complete privilege and production secret audit pending |
| 32 Backup | P/X | encrypted backup and scoped recovery tests; actual independent restore/media backup and import mapping pending |
| 33 UI/UX | P/B | 12-group layout, brand, POS compactness, mobile geometry; native cold restart and 412 width CI failure, all nested dialogs and physical scaling pending |
| 34 QA | P/B | PR31 hardening 62 test files passed; native 4/5 widths, PR30 native release 0/3 runtime despite compilation; no gate waiver |
| 35 Performance | P/X | bounded pages, image optimization, cold-start diagnostics; low-RAM physical benchmarks and extended stability pending |

## Reference code and licensing
- BillSathi https://github.com/tungaantu/BillSathi tree b33b6c7050b92b5dd6101449993cbbf5c20b9bba, 424 entries, MIT license read. Sampled payments.ts, stock-sales.ts, recurring-invoices.ts: observed-vs-confirmed payment, net-of-return category aggregation, transactional recurrence checkpoint. SQLite/Electron not directly compatible with Supabase/Tauri.
- Simple Invoicing https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software tree f6b8c6cb7ae5e73ce3700cffa6d3f66f81ec30b2, 1612 entries, MIT license read. Sampled payments route, stock-applied migration, monthly-repeat migration: invoice payment allocations, historical stock effect snapshot, next-date recurrence. Python/Postgres API stack differs. No third-party code copied; future substantial MIT reuse must carry original notices.
- myBillBook https://mybillbook.in/s/features/gst-billing-and-invoicing/ and https://mybillbook.in/s/inventory-management-app/ functional benchmark only. No proprietary source/branding reuse.

## This candidate
Date presets, equal-length comparison, current-stock capital/demand signals, missing-cost and pending-stock exclusions, regression tests, boot-ready and wake-state diagnostics. No live sale or production schema mutation. Native checks must pass rather than treating failures as infrastructure automatically. Physical device verification and release remain open. Prioritize native regression and data integrity before adding irreversible financial posting features.
