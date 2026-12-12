/* ==========================================================================
   Erika Prime Pharmacy — site configuration
   --------------------------------------------------------------------------
   This is the ONLY file that needs editing to connect the live medicine
   price list. No build step, no API key, no redeploy after a data change.

   1. Publish the dedicated medicine sheet as CSV:
      File > Share > Publish to web > (sheet) > Comma-separated values (.csv)
   2. Paste the resulting URL below, between the quotes.
      It looks like:
      https://docs.google.com/spreadsheets/d/e/2PACX-xxxx/pub?gid=0&single=true&output=csv
   3. Save. Reload the site. Done.

   Leave it empty ("") and the site shows the "being updated" notice instead
   of breaking — that is the expected state until the sheet goes live.
   ========================================================================== */

window.ERIKA_CONFIG = {
  /* Published Google Sheets CSV URL. Must be the published-CSV link, not the
     normal /edit link, and must be publicly readable. */
  medicineCsvUrl: "",

  /* Re-fetch the sheet while the page stays open. Set 0 to disable.
     The tab must be visible for a refresh to run. */
  autoRefreshMinutes: 15,

  /* Optional fallback "last updated" label (YYYY-MM-DD) used only when the
     sheet itself does not carry an updated-on column. Leave "" to hide it. */
  lastUpdatedFallback: "",

  /* Optional overrides for the contact card. The confirmed phone number,
     email address and 24-hour opening hours are already published in
     index.html; only set these if they change. Leave "" to keep the markup. */
  phone: "",
  email: "",

  /* Rows per page choices offered in the UI. */
  pageSizeOptions: [25, 50, 100],
  defaultPageSize: 25
};
