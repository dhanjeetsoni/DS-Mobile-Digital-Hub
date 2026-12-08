# UI release candidate — 2026-12-08

Source revision: 569279848867968a48aa587aebfb6dddf41e2055. This branch is for the existing native artifact build pipeline only. It is not a production deployment, does not create an app update manifest and must not be marked live until the matching PR and native acceptance checks pass. All acceptance data must be synthetic. No production financial transactions or provider sends are authorized as test fixtures.

Build and review Windows installer, Owner APK, Staff APK, signing verification and native runtime evidence. If any gate fails, do not publish the artifacts as stable.
