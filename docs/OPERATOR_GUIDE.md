# Operator Guide — QR Studio (`QR-Gen`)

## Creating a Custom Static QR Code (No Sign-In Needed)

1. Open [qr.setandsignal.com](https://qr.setandsignal.com).
2. Enter your URL, Wi-Fi network, text, email, phone, or SMS payload.
3. Customize the visual style:
   - **Colors & Gradient:** foreground color, gradient accent, background color, and preset swatches. Watch the live **Contrast** badge (`>= 4.5:1` recommended for reliable phone scanning).
   - **Dot & Eye Styles:** `Square`, `Rounded`, `Circles / Dots`, `Soft Square`, `Diamonds`, plus `Rounded`, `Square`, or `Pill` corner eyes and optional two-tone eye accent.
   - **Center Logo / Badge:** upload a local PNG/JPG/WebP/SVG (never uploaded to a server) or enter a short monogram (`max 6 chars`), pick a frame (`Diamond`, `Circle`, `Rounded Square`), scale slider (auto-capped for Level-H error correction), and border ring.
4. Optionally add **Print card text & size** (top header, caption, second line, and `2 in`–`6 in` print size).
5. Export directly in your browser:
   - **Download SVG:** lossless vector for Illustrator, Canva, Figma, or print shops.
   - **Download PNG:** 1024×1024 high-res raster.
   - **Download PDF:** zero-dependency vector PDF 1.4 (`72 pt/in` print geometry + quiet zone).
   - **Print Card / Sheet of 8:** cut-ready browser print layouts.

## Batch Print Sheets & CSV Import

1. Switch to the **Batch Print Sheets** tab.
2. Either pick a preset template (**Tables & Rooms**, **Lobby & Event Signage**, **Inventory & Gear**), **OR** expand **Import Batch CSV (`label, url, zone`)**:
   - Click **Sample CSV** to download a template.
   - Upload a `.csv` file or paste up to `200` rows directly.
   - Click **Generate Sheets from CSV** to render printable QR cards grouped by zone (100% offline, zero server uploads).
3. Click **Print Sheets** (disable browser headers/footers in the print dialog for clean borders).

## Dynamic Shortlinks & Scan Analytics (Free Sign-In)

1. Click **Get Free Dynamic Links →** to sign in with Set & Signal.
2. Mint editable `/r/:code` and `/q/:code` links that can be redirected anytime without reprinting signage.
3. Open **My Links & Scans** for human vs. bot-preview filtering, QR vs. shortlink splits, daily trend charts, and CSV export.
4. Open **Events & Reflinks** to pull connected catalog events and promoter reflinks directly into batch print sheets.

## Community Branding & Privacy

- Static codes, uploaded logos, PDFs, SVGs, PNGs, and CSV batch sheets execute **entirely inside the browser**.
- Zero client names appear on community pages (`/`, `/about`, `/pricing`, `/help`).
