# UI + immediate sync release candidate — 2026-12-09

Source revision: 9ed1e1533cd1b32be62c476ced40daaed5f6c247. Existing UI release checks passed before the sync change. Includes event-driven local queue replay, faster scoped staff refresh, and the live Telegram committed-outbox wake migration. This branch is for candidate builds; do not mark live until matching acceptance passes. All acceptance data must be synthetic. No production financial transactions or provider sends are used as test fixtures.
