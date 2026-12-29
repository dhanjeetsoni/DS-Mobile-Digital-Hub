# Jai Ambey CyberCafe

Standalone workspace for Android and Windows. Package identifier: `com.jaiambey.cybercafe`. The Unified app and its production database are unchanged. This app is offline-first, with an independent local ledger on each device. No automatic multi-device cloud sync or historical import is enabled in this release. Export password-encrypted backups and do not use separate device ledgers as if they automatically reconcile.

## Working tools

- Universal PDF/image print layouts, A-series and custom paper sizes, copy counts, page ranges, N-up layouts, grayscale, duplex settings, printer profiles and reusable defaults.
- ID cards with exact dimensions, front/back or mixed files, adjustable layout placement, guides, cropping and image adjustment.
- Passport photo quantity, size presets, custom pixels, local editing, plain-background replacement and local face crop suggestions with a built-in detector.
- PDF merge, split, selected pages, reorder, duplicate, rotate through raster editing, insert blank, compression, JPG/PNG, extracted text, local Hindi/English OCR. Unedited unencrypted PDF pages retain the original page contents during merge/split; raster operations lose selectable text.
- Camera file capture where supported, QR LAN receiving on a trusted network (one file/5 minutes), photo/signature resizing.
- Owner and staff device PINs, service rates, mixed payments, Khata collections, refund accounting, expenses, opening cash, daily totals, print queue/confirmation, supply counts and estimated ink/profit.
- Optional native Telegram service-bill text and PDF, configured per device, with pending/uncertain delivery status. No customer originals are attached.
- Session-only customer documents. Windows opens print-ready PDFs in the default viewer and clears its temporary copies on confirmation or next launch. Android opens the OS print service. Choose the actual printer and 100%/actual size in the viewer or printer dialog. Printer settings are profiles, not direct printer-driver control. Hardware paper/ink output requires operator confirmation; stock consumption is recorded once.
- Encrypted backup export and explicit restore. Device PIN provides application access segregation, not protection from someone with operating-system administrator access.

## Build

`npm ci`, `npm test`, `npm run build`. For Windows `npm run tauri -- build`; Android uses the dedicated GitHub Actions workflow and the existing authorized Android signing key, while installing under the separate package identifier.

## v1.1.0 — Photo editor and printer destinations

- Open any source image using **Edit image**. Move the crop frame with the mouse or touch, drag any corner, use the zoom slider, align a face, rotate, and lock the passport/ID print aspect ratio. Apply edits to the sheet preview, then use Undo if necessary.
- **Remove background (AI)** uses a bundled Google MediaPipe Selfie Multiclass Segmentation model. It segments people from complex backgrounds locally, not arbitrary objects, and may need adjustment for fine hair or difficult lighting. Select a solid background, soften edges, compare the original, or export a transparent PNG. No customer photos are sent to an AI provider. The model is downloaded only at build time from the version-pinned official model URL in `scripts/fetch-portrait-model.mjs` and SHA-256 verified. MediaPipe's Apache 2.0 license is shipped in the app.
- **Connected printers** shows installed Windows queues and OS-reported state, or the Android system picker and detected USB printer-class devices. Choose a destination or refresh. Windows direct printing rasterizes one PDF page at a time at the selected DPI and submits to the selected driver via PrintDocument; the accounting ledger records delivery only after operator confirmation.
- Android uses its normal print service for USB, Bluetooth and other driver-managed printers. On both platforms, add a private local IPv4 IPP/IPPS printer by its actual URI. Direct network submission requires PDF support, compatible media, sides and actual-size scaling support. No raw port or external network printing. Windows queue statuses and USB attachment are not proof of hardware readiness; the actual printer must be checked. No silent substitution of an unavailable selected printer.
- For real printer setup: install the device driver/service, refresh destinations, load the selected paper, print a test ID/passport sheet and measure the output with a ruler. Non-borderless hardware cannot print beyond its physical margins. The app cannot guarantee the physical output of a specific attached printer.
- Device-local ledger and saved layouts are preserved under the same application identifier; no account or main Unified app changes.
