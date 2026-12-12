# Erika Prime Pharmacy — website

Static, single-page pharmacy information site for **Erika Prime Pharmacy**, Mathura, Uttar Pradesh.
Public medicine price list loaded from a **published Google Sheets CSV**. No backend, no database,
no login, no paid services, no API keys.

- `index.html` — the whole page (hero, about, team, drug licences, price list, contact, footer)
- `styles.css` — design system and layout
- `app.js` — CSV loading, validation, search, sorting, pagination
- `config.js` — the only file you edit to connect the live sheet
- `vendor/papaparse.min.js` — Papa Parse 5.4.1, vendored (no CDN dependency at runtime)
- `templates/medicine-upload-template.csv` — header row for the sheet
- `assets/images/` — proprietor and pharmacist photographs
- `assets/documents/` — Form 20 and Form 21 licence scans (JPEG, displayed inline)

---

## 1. Run the website locally

A static server is required (opening `index.html` via `file://` blocks the CSV fetch).

```bash
cd C:\Projects\pharmacyWebsite
python -m http.server 8080
# then open http://localhost:8080
```

Any equivalent works: `npx serve .`, `npx http-server -p 8080`, or the VS Code Live Server
extension. Stop the server with `Ctrl + C`.

With no `medicineCsvUrl` configured, the price section shows the prepared notice instead of
an error. That is the expected state until step 5 is done.

---

## 2. Create the Google Sheet

1. Go to <https://sheets.new> and name the file e.g. **Erika Prime — Medicine Price List**.
2. In row 1, put exactly these headers in columns A–D:

   | A | B | C | D |
   |---|---|---|---|
   | Medicine Name | Salt | PTR | PTC |

3. Do not add a title row, logo, merged cells, filter rows or blank columns before the headers.
   Row 1 must be the header row; data starts in row 2.
4. Keep **this one sheet** dedicated to the public price list. Do not publish, link or embed any
   other sheet from the same spreadsheet.

Only these four columns are displayed. Additional columns are accepted but not shown — in
particular `Manufacturer`, `Packing` and `MRP` are read only to make the search box match a
manufacturer or pack size. The optional `Last Updated` (or `Updated On`) column shows
"Last updated: …" under the table.

Header matching ignores case, spaces and symbols, so `PTR (₹)`, `PTR(₹)`, `P.T.R` and `ptr`
all work. Common Marg ERP names such as `Item Name`, `Company` and `Salt` are also recognised.

`templates/medicine-upload-template.csv` contains the header row only — open it in Excel or
paste its first line into cell A1 of the sheet.

---

## 3. Import medicine data from Marg ERP

1. In Marg ERP, export the retail medicine master / price list to **Excel (.xlsx)** or CSV.
2. Open the export and delete title rows, totals rows, repeated headers and any merged cells.
   Only genuine medicine rows should remain.
3. Map the Marg columns onto the four displayed headers (extras may stay; they are ignored):

   | Site column | Typical Marg column |
   |---|---|
   | Medicine Name | Item / Product / Description |
   | Salt | Salt / Composition |
   | PTR | PTR / Purchase Rate |
   | PTC | PTC / Selling Price / Retail Rate |

4. Save as **CSV UTF-8 (comma delimited)**.
5. In Google Sheets: **File → Import → Upload**, choose *Replace current sheet* (or *Append* for
   incremental updates), and set the separator to Comma.
6. Check that PTR and PTC landed in numeric columns. Strip `₹` and thousands separators if the
   export includes them — the site tolerates both, but clean numbers sort correctly.

Prices must be real prices from your billing system. Do not hand-type placeholder prices into the
live sheet.

---

## 4. Publish only the price-list sheet as CSV

1. **File → Share → Publish to web**.
2. Under *Link*, choose the price-list sheet (**not** "Entire document") and the format
   **Comma-separated values (.csv)**.
3. Click **Publish**, confirm, and copy the URL. It looks like:

   ```
   https://docs.google.com/spreadsheets/d/e/2PACX-1v.../pub?gid=0&single=true&output=csv
   ```

4. Set sharing to *Anyone with the link — Viewer* (needed for the CSV to be readable), while the
   editable file stays restricted to authorised owners. Publishing the CSV does not publish the
   rest of the spreadsheet.

Never publish supplier invoices, patient data, purchase registers or internal business sheets.

---

## 5. Configure the CSV URL

Open `config.js` and paste the URL:

```js
window.ERIKA_CONFIG = {
  medicineCsvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-.../pub?gid=0&single=true&output=csv",
  ...
};
```

Save, reload the site. Other options in the same file:

| Key | Meaning |
|---|---|
| `autoRefreshMinutes` | Re-fetch while the tab is open (default `15`, `0` disables). |
| `lastUpdatedFallback` | Shown only if the sheet has no `Last Updated` column. Format `YYYY-MM-DD`. |
| `phone`, `email` | Optional overrides for the contact card. The confirmed number `8979737091`, email `rohitjainrkgit@gmail.com` and 24-hour opening hours are already published in `index.html`; set these only if they change. |
| `pageSizeOptions`, `defaultPageSize` | Rows-per-page choices (default 25 / 50 / 100). |

---

## 6. Update medicine prices without touching the website

Edit the Google Sheet (or re-import from Marg) and wait a few seconds for Google to re-publish.
The site fetches the published CSV on every page load, so **no code change and no redeployment is
needed**. Users can also press **Refresh data**, and the page re-fetches automatically every
`autoRefreshMinutes` while it stays open.

---

## 7. Deploy on Cloudflare Pages (free)

**Option A — Git integration**

1. Push this folder to a GitHub/GitLab repository.
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
3. Build settings: **Framework preset: None**, **Build command: (empty)**,
   **Build output directory: `/`** (repo root).
4. Deploy. Every push to the branch redeploys.

**Option B — direct upload**

```bash
npx wrangler pages deploy . --project-name=erika-prime-pharmacy
```

Vercel works the same way: *New Project → import repo → Framework preset: Other → Build command
empty → Output directory `.`*.

After deployment, replace the placeholder `https://example.com/` values used by `canonical`,
Open Graph (`og:url`) and the JSON-LD `url`/`logo` in `index.html` with the real domain, then
add a `Sitemap:` line to `robots.txt` if you create a `sitemap.xml`.

---

## 8. Connect a custom domain

1. Cloudflare Pages project → **Custom domains → Set up a domain**.
2. Enter the domain (e.g. `erikaprimepharmacy.com`) and follow the DNS instructions.
   - Domain already on Cloudflare: the CNAME is created automatically.
   - Domain elsewhere: point the CNAME to `<project>.pages.dev` at your registrar.
3. HTTPS is provisioned automatically. Redirect the `www` variant to the apex (or the reverse)
   under **Rules → Redirects** so only one canonical host is indexed.

---

## 9. Replace photographs and licence scans

Keep these exact paths and filenames — the HTML references them directly:

| File | Content |
|---|---|
| `assets/images/proprietor.jpeg` | Photograph of Rohit Jain (proprietor) |
| `assets/images/pharmacist.jpeg` | Photograph of Mr. Bhanu Pratap (registered pharmacist) |
| `assets/documents/drug-licence-form-20.jpg` | Scan of the licence issued under Rule 61(1) — number `RLF20UP2026008656` |
| `assets/documents/drug-licence-form-21.jpg` | Scan of the licence issued under Rule 61(2) — number `RLF21UP2026008654` |

- Photographs: square crop recommended (they render at 148 × 148 px), JPEG, roughly 600 × 600 px,
  face centred. Use the original photographs — do not retouch or replace faces.
- Licence scans: single-page JPEGs of the untouched scans, portrait, about 1700 × 2450 px. They are
  displayed inline in the licence cards and enlarge in a dialog on click. **No PDF is linked or
  served by the site** — do not add the PDFs back into this folder, or they become downloadable at
  a predictable URL. Keep the originals outside the deploy folder (see below).
- The displayed scans were rendered from the two source PDFs at 2.5× (≈206 DPI). To refresh them
  after a licence is reissued, re-render the new PDF to JPEG at that size and replace the file —
  keep the same filename.
- **Which scan is which — verified.** The source PDFs were checked against their embedded text
  layer: Form 20 prints `RLF20UP2026008656` (Rule 61(1), 16-APR-2026, valid to 15-Apr-2031, file
  `UP/RL/F19/2026/09277`, site `UP0126303`); Form 21 prints `RLF21UP2026008654` (Rule 61(2), same
  dates and file number) with the *Schedule C and C(1)* wording. Keep each scan matched to its card.

**Where the source PDFs went:** they were moved out of the website folder to
`C:\Projects\pharmacyWebsite-originals\` so they are not published. That folder is a local archive
only; do not upload it.

**If a scan file is missing**, its card hides the image and shows an amber note asking visitors to
contact the pharmacy. The same applies to a missing photograph, which falls back to
`assets/images/placeholder-person.svg` (a neutral silhouette, labelled "Photograph pending upload").

---

## 10. Verify the public medicine data is loading

1. Serve the site (step 1) and open it.
2. Scroll to **Medicine Price List**. The table should list real medicines, and the line above it
   should read e.g. *"Showing 1–25 of 12,480 medicines"*.
3. Type part of a medicine name → the count switches to *"… matching medicines (total … in list)"*.
4. Click a column header twice → ascending then descending; `aria-sort` changes with it.
5. Change *Rows per page* to 50 → page count halves.
6. Confirm the table shows exactly four columns — **Medicine Name, Salt, PTR, PTC** — and no
   batch number, expiry, MRP, packing or manufacturer column, and no download/print controls.
7. In DevTools → **Network**, confirm one request to `docs.google.com/...output=csv` returning
   `200` with `text/csv`.
8. Edit a price in the sheet, press **Refresh data**, confirm the new value appears.
9. Scroll to **Drug Licences** → both scans are visible on the page. Click a scan: it enlarges in a
   dialog over the page, and `Esc` or the close button returns. No new tab, no PDF viewer, no
   download prompt.

Failure modes you should see, not silent blanks:

| Situation | What the page shows |
|---|---|
| `medicineCsvUrl` empty | "Medicine price list is currently being updated. Please check again shortly." |
| Sheet published but empty / no rows | Error state with a Retry button |
| `Medicine Name` column missing | Error naming the missing column and listing the headers it found |
| Link returns the Google HTML page | Error asking you to re-publish as CSV |
| Offline / DNS failure | Error state with a Retry button |

---

## Column reference

| # | Column | Source header | Required | Notes |
|---|---|---|---|---|
| # | Column | Source header | Required | Notes |
|---|---|---|---|---|
| 1 | Medicine Name | `Medicine Name` | **yes** | Sorting and search target |
| 2 | Salt | `Salt` or `Composition` | no | Composition; searched together with name |
| 3 | PTR (₹) | `PTR` | no | Price to retailer |
| 4 | PTC (₹) | `PTC` | no | Price to customer at the pharmacy counter |

Accepted but not displayed (search index only): `Manufacturer`, `Packing`, `MRP`.
`Last Updated` is optional and only drives the "Last updated" line.

Missing values render as `—` rather than `0`, so a blank PTC is never mistaken for a free item.

---

## Notes on behaviour and limits

- The table renders only the current page (25 / 50 / 100 rows), so 20,000+ records stay responsive.
  Search filters across a pre-lowercased index built once per fetch; typing is debounced 140 ms.
- The list is display-only: there is no CSV export, no print button and no download control on the
  medicine table. Licence scans are images embedded in the cards — there is no link, no PDF and no
  download control; clicking a scan only enlarges it in an in-page dialog.
- All sheet text is inserted with `textContent`, so a medicine name containing `<script>` renders
  as text and cannot execute.
- Quoted CSV fields, embedded commas and `₹`/comma-formatted numbers are handled by Papa Parse and
  the money parser.
- Rows with no name, manufacturer or composition are dropped as empty.
- No cookies, no analytics, no authentication, no third-party requests at runtime (Papa Parse is
  vendored locally).
