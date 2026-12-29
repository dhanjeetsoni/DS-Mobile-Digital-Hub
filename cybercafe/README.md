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
