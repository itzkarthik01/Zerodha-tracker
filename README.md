# Folio — Zerodha Portfolio Tracker

A clean, financial-year-aware portfolio tracker. Upload CSVs from Zerodha Console and track your portfolio across FY25-26, FY26-27, and beyond.

## Features
- **FY-wise tracking** — Switch between financial years and compare them side-by-side
- **CSV upload** — Works with Zerodha Holdings & P&L exports (no API key needed)
- **Live prices** — Fetches real NSE prices via Yahoo Finance (free)
- **Charts** — Portfolio value line chart, allocation pie, FY comparison bar chart
- **P&L breakdown** — Unrealised and Realised separately

---

## How to Host on GitHub Pages (Free)

### Step 1 — Create GitHub Repository
1. Go to [github.com](https://github.com) → **New repository**
2. Name it: `folio-tracker` (or anything you like)
3. Set to **Public**
4. Click **Create repository**

### Step 2 — Upload Files
Upload these 3 files to the repo:
- `index.html`
- `style.css`
- `app.js`

### Step 3 — Enable GitHub Pages
1. Go to repo **Settings** → **Pages**
2. Under **Source**, select `main` branch → `/ (root)`
3. Click **Save**

Your site will be live at:
```
https://<your-username>.github.io/folio-tracker/
```

---

## How to Export CSVs from Zerodha

### Holdings CSV
1. Login to [kite.zerodha.com](https://kite.zerodha.com)
2. Go to **Portfolio** → **Holdings**
3. Click the download icon (↓) → Download as CSV

### P&L CSV
1. Go to [console.zerodha.com](https://console.zerodha.com)
2. **Reports** → **P&L**
3. Select Financial Year (e.g., FY 2025–26)
4. Click **Download**

### Upload to Folio
1. Open your hosted page
2. Click **Upload CSV** or drag & drop
3. Upload one or both files — app auto-detects Holdings vs P&L

---

## Column Format Expected

The app auto-detects columns, but Zerodha's default export works perfectly.
Supported column names:
- Symbol: `tradingsymbol`, `symbol`, `instrument`
- Quantity: `quantity`, `qty`
- Avg Price: `average cost`, `average price`, `avg price`
- Date: `trade date`, `buy date`, `date`

---

## Live Price Refresh
Click **↻ Refresh Prices** to fetch latest NSE prices via Yahoo Finance (free, no key needed).
Prices update the Current Value, P&L, and Return % columns.

> Note: Yahoo Finance data may have a ~15 min delay.
