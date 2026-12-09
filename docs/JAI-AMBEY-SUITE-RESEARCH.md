# Jai Ambey business suite

## Reference benchmark
Public MyBillBook docs: https://knowledge.mybillbook.in/en/help/articles/0277647-scan-and-record-a-purchase-bill-with-mira-ai-web ; https://mybillbook.in/s/features/business-reports/ ; https://mybillbook.in/s/pos-billing-software/ ; https://mybillbook.in/s/business-management-software/ . Independent implementation, no proprietary source or branding copied.

## Purchase review contract
Owner/full-access manager only; staff cannot read/write drafts. Image SHA-256 and supplier+bill number prevent duplicate import/posting. Revision protects concurrent edits. Approval creates or explicitly restocks verified catalog items, then one atomic purchase with FIFO, supplier credit and synchronized snapshot. No inventory changes before approval. Original invoice image is stored in a private 4 MiB Storage bucket, keyed to shop, draft and SHA-256; only owner/full-access manager can read it. Failed uploads remain visible as local-only and can be retried. Actual product crop must be confirmed, no invented photo. OCR model may return a candidate crop box only when a real image is present. Current scope JPEG/PNG/WebP ≤4 MB, 100 lines, whole-bill approval. Serialized phones must be registered through dedicated IMEI workflow; GST gross-purchase ledger is not statutory ITC filing. Book date = approval day IST; original date retained in notes. Existing-product selling price is not silently overwritten.

## Branding
Jai Ambey Mobiles & Electronics, poster palette saffron/gold/royal blue, devotional line on screen/standard invoice. Preserve existing native application identifiers, executable path, DB keys, invoice numbering and stored history for update compatibility. Raw poster image is not embedded in this commit; compact brand treatment avoids slowing billing.
