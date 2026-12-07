# ⛵ Pamboat Tracker

An offline app for tracking a fishing boat's **starting costs (capital)**, the **expenses of each trip** (gasoline, diesel, ice, food), the **fish sold**, and **crew pay**. It shows how much of the capital you have already recovered.

## How the computation works

```
Net per trip  = Fish sales − Trip expenses − Crew pay
Recovered     = total Net of all trips
Progress      = Recovered ÷ Total capital
Trips left    = (Capital − Recovered) ÷ Average net per trip
```

Once Recovered goes past the Capital, the app shows **"Fully recovered!"** along with your profit.

## Features
- **Capital**: item name, category (Boat, Net/Pokot, Engine, Tools, Materials, Repair…), quantity, price, total
- **Trips**: expenses (quick buttons for Gasoline/Diesel/Ice/Food…), fish sold (fish type and kilo are optional, kilo × price per kilo is computed automatically), crew pay
- **Quick split**: give the crew a % of (sales − expenses), divided equally
- **Multiple boats**, with an "All boats" view
- **Dashboard**: progress bar, estimated trips left, fuel total, top catch, monthly totals
- **Backup / Restore** (JSON file) and **Export to Excel** (CSV)
- Works **100% offline** after the first install

## How to put it on your Android phone (one-time, needs internet)

The app needs to be hosted online **once** so the phone can install it. After that it works offline.

### Option A: Netlify Drop (easiest, free)
1. On a PC, open https://app.netlify.com/drop (create a free account).
2. Drag the whole **`bangka-tracker`** folder onto the page.
3. You get a link like `https://something.netlify.app`. Open it in **Chrome** on the phone.
4. Chrome menu (⋮) → **Add to Home screen** / **Install app**.
5. Done! Open it from the home screen; it now works even without load or signal.

### Option B: GitHub Pages (free)
1. Create a GitHub repository and upload the files in this folder.
2. Settings → Pages → Deploy from branch → `main` / root.
3. Open the link on the phone in Chrome → **Install app**.

## Try it on the PC
Just double-click `index.html` to open it in Chrome or Edge. Your data is saved in that browser.
(Offline install only works once it's hosted, as described above.)

## ⚠️ Important: Backup
Data is saved **only on the phone** (in Chrome's storage). If you uninstall the app, clear Chrome data, or the phone breaks, **the data is lost**.
➡️ Go to **More → Save Backup** every week and send the file to Google Drive, Messenger, or email.
To move to a new phone: install the app there, then **More → Restore** and pick the backup file.

## Updating the app later
If the code changes, upload it again to Netlify/GitHub. To make sure phones pick up the new version, change `CACHE = 'bangka-tracker-v1'` in `sw.js` to `v2`, `v3`, and so on. Your data will **not** be deleted.

## Files
| File | Purpose |
|---|---|
| `index.html` | App layout |
| `styles.css` | Design (mobile-first) |
| `app.js` | All the logic: computation, forms, backup |
| `sw.js` | Offline support (caches the app files) |
| `manifest.webmanifest` | App name and icon for installing |
| `icons/` | App icons |
