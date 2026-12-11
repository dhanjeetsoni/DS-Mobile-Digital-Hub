# Windows + Android shop acceptance checklist

This checklist is for the physical-device and actual shop acceptance that automated CI cannot prove. Use the latest **successful** build of the same source revision on both devices. Keep the existing backup, do not uninstall an installed app containing pending transactions, and do not make an unsigned or unverified updater live.

## Before starting
- [ ] Owner: export an encrypted backup and keep its password separately. Confirm that Offline & Cloud Sync Center shows no unexplained pending operations before installing or switching accounts.
- [ ] Record the Windows and Android app version/build numbers, Android model/version, Windows version, and printer model. Use an authorized test account/store if available. Do not create fictitious receipts in the live accounting ledger.
- [ ] Install Windows EXE and unified Android APK from the same successful GitHub Actions build. Confirm source/version reports and whether signing is present. A CI artifact is not automatically a production OTA release.

## Device and counter checks
- [ ] Windows owner and staff: sign in, open dashboard, inventory, POS, and calculator. Lock/unlock and relaunch. On Android repeat staff and owner Lite/Pro; check fingerprint only on a supported device, and confirm PIN fallback.
- [ ] Android camera: grant and deny permission, scan one real barcode/IMEI (including IMEI2), retake a stock photo twice; confirm only the latest photo/details are saved. Verify pending-review product on Windows before approving.
- [ ] Test Bluetooth/USB thermal printer at supported 58/80 mm width, barcode scanner and PDF invoice. Check name, quantity, rupee amounts, GST if enabled, totals and IMEI. On Unified Android, pair a Bluetooth Classic Serial Port printer in Android Settings, then select Paired Bluetooth Printer on the invoice. Disconnect/reconnect the printer and check that a reprint does not record a second sale.
- [ ] Make one legitimate low-value counter sale from each platform/account as part of actual shop work. Verify exactly one invoice, correct stock change, payment and daily galla. Try hold/resume, split and credit only when legitimate; verify customer/payment fields are not carried into the next bill.
- [ ] On another signed-in device, confirm updated stock and invoice; turn internet off for one legitimate transaction only if offline mode is configured and authorized. Reconnect, confirm one synced transaction, and no duplicate invoice or negative stock. Do not clear data or uninstall while pending.
- [ ] For actual shop work, verify Telegram text plus PDF for POS, Xerox/cybercafe, other service, SIM/repair where applicable, return and exchange. Compare invoice numbers and totals; do not send fake customer notifications. Check the outbox if delayed.
- [ ] Test WhatsApp only after official provider configuration and customer consent. Confirm the R2 photo opens on both devices; test encrypted backup restore in a separate disposable environment, never over the only live copy.
- [ ] Check small-screen scrolling, keyboard, light/dark, accessibility, and touch targets on actual devices. Record any crash, stuck state, incorrect total or hidden button.
- [ ] Owner/accountant: verify actual opening balances, bank credits, GST and day closing against source records. Public storefront requires its own HTTPS hosting and expiring catalog link test.

## Reporting a bug
Send platform, app version/build, role, module, numbered reproduction steps, expected and actual result, and screenshot/video or invoice ID if appropriate. Do not send passwords, PINs, API keys, full IMEIs, or customer personal data. If money/stock may be wrong, stop repeating the transaction and check invoice history and sync queue first.

Automated test coverage includes synthetic browser platform variants, local-only checkout, offline reload, held carts, inventory and theme rendering; native runner/emulator coverage does not replace real hardware testing. Production sign-off is separate from software test PASS.
