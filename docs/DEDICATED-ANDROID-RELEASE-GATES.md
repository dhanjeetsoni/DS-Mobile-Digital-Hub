# Dedicated Android release gates

The existing unified mobile package stays unchanged. Staff and Owner shells use separate Android application IDs and the same mobile UI, with entry restrictions based on the server-verified profile. Owner shell uses a Full Access login issued through Staff Access Manager. Existing server permissions remain authoritative. Separate APKs do not receive unified OTA downloads: dedicated OTA publication is deliberately blocked until separate backend channels, package/signature validation and real upgrade tests are completed.

CI must pass for the exact revision: all existing hardening, browser acceptance (including cross-role rejection), signed native builds, and emulator boot/login/restart for all three packages. The cold-start and memory samples are emulator diagnostics, not physical low-RAM optimization or long-duration evidence. Production publication still requires verified real stock/sale/Telegram and physical device acceptance. Never use real inventory as synthetic test fixtures.

The branch candidate also runs a five-minute two-client browser soak against a shared synthetic authoritative stock source and an OS-level in-place upgrade from previously verified unified APK run 48252330195. These are bounded synthetic and hosted-emulator tests; neither claims live shop or end-to-end updater delivery.
