# QR-Gen Roadmap

Tracked against the [Set & Signal fleet roadmap](https://github.com/thedavidteter/setandsignal/blob/main/ROADMAP.md).

- **v1.0 — Full Studio (shipped):** Set & Signal Hub OAuth 2.1 SSO, D1+KV dynamic shortlinks (`/r/:code`) and QR redirects (`/q/:code`), read-only sync for `ss_events` and `ss_reflinks`, human vs bot preview scan analytics (daily trend, device/OS, geo, referrer, CSV export), tracked & offline batch print sheets, and zero legacy estate-sale branding.
- **Next — Fleet Shortlink API & Talent Pipeline:** Mint tracked shortlinks from `talent-crm`, `social-engine`, and `teter-marketing` via the `PLATFORM_ADMIN_TOKEN` API (`entity_type: "talent" | "campaign"`), powering external Link-in-Bio / Talent EPK pages while keeping Link-in-Bio hosting separate from `qr-gen`.
- **Later:** Custom branded short domains, expiring QR passes, and webhook alerts for milestone scans.
