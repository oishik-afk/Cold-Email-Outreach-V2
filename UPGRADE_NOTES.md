# Cold Email Outreach V3 - Recovery Release

This release was prepared from the user's uploaded rollback archive (`Cold-Email-Outreach-V2-main.zip`). It is **not** the previously reverted dynamic-boundary implementation.

## What changed

1. **Opportunity scores, not engagement labels**: `leadTier` is now Low Opportunity (0-34), Medium Opportunity (35-54), or High Opportunity (55-100). Marketing scores **do not prove buyer interest**.
2. **Candidate over-discovery**: `maxPlacesPerSearch` is a **target number of saved businesses per search/location**, while `discoveryMultiplier` (default 4) raises the maximum number of Google Maps candidates crawled. E.g. target 10 means up to 40 discovered candidates; then post-enrichment filters and target limits apply. This is still *best effort* and can return fewer than 10 when available results or qualification are insufficient. Larger pools increase Apify/Hunter costs.
3. **Relevant car rentals**: filters out listings explicitly marked taxi, limo, etc. for car rental / cab rental searches; leaves other sectors permissive rather than applying arbitrary category restrictions. `categoryMatchMode=off` disables it.
4. **Location**: `locationMode=city` checks the requested first location token against the Google Maps address/city and rejects confidently different city labels. Uncertain addresses (including some districts) are **retained but marked unverified**. It works for arbitrary location text with no Toronto-specific list. It is **not** guaranteed municipal boundary verification; to make that strict for every country requires official polygon/point geocoding and reliably extracted business coordinates. `locationMode=off` disables this check.
5. **Hunter Company Enrichment**: when enabled and a Hunter API key is present, looks up `companies/find` per business domain, reuses a persisted per-domain cache, and outputs `employeeCount`, `employeeRange`, `businessSize`, `sizeSource`, `smeProspect`, and `msmeEvidence`. `maxCompanyLookups` bounds paid calls. Hunter employee counts are third-party estimates, **not registered MSME verification**. India and other jurisdictions require their own rules and evidence, which are not provided here.
6. All previous Hunter Domain Search, full email list, and Decision Maker > People > Generic primary email selection are retained.
7. Run summary: open Apify key-value store record `RUN_SUMMARY` or the log to see discovered, rejected by different city/type, unknown-location, saved, company enrichment call counts, and saved-per-query totals.

## Input settings for first test

- Search term: `Car rental`
- Location: `Toronto, ON, Canada` (or any other place)
- `maxPlacesPerSearch`: `10`
- `discoveryMultiplier`: `4`
- `locationMode`: `city`
- `categoryMatchMode`: `relevant`
- `hunterCompanyEnrichment`: enabled only if you authorize Hunter credits
- `maxCompanyLookups`: `10` for first test
- Keep `onlyWithEmail` off and `minLeadScore` at 0 on the first run.

## Build and deployment

Copy all project contents into your cloned repository **without replacing `.git`**, inspect secrets and Git diff, then commit/push and build the Actor from the new Git commit. Avoid overwriting the Actor input secret. Tests: `npm install` then `npm test`. Test a small live run before relying on results.

## Known limitations

- Google Maps UI and place URLs change over time, and can result in fewer candidates.
- Post-crawl filtering might still leave fewer than the requested count. The target is not a guarantee and duplicate places across different searches can lower counts.
- Geography is best-effort address validation, not polygon-level enforcement. Unknown addresses are flagged rather than silently discarded; review those rows.
- Hunter Company Enrichment has costs, coverage limits, and possible access restrictions. Only found company-size evidence is categorized. Exact Canadian size boundaries may need adjustment for your outreach policies; this is not official legal verification.
- No live Apify or Hunter API run is included in this release.
