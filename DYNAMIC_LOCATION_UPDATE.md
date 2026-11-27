# Dynamic location filtering — November 2026

This version removes Toronto-specific filtering rules. It uses **each location entered** in the Apify Input tab independently, whether city, region, province/state, or country.

## Setup for accurate municipal boundaries

1. Obtain a [Geoapify API key](https://myprojects.geoapify.com/) with Geocoding and Boundaries API access.
2. Enter the key into the new **Geoapify API key for accurate location boundaries** secret field on Apify, or set `GEOAPIFY_API_KEY` as a secret environment variable.
3. Keep **Target area filter** set to `city_only` (now means the selected administrative location, not hardcoded Toronto).
4. Type your target location in **Locations** — examples: `Toronto, Ontario, Canada`, `Vancouver, BC, Canada`, `Kolkata, West Bengal, India`, `Ontario, Canada`, `Canada`.
5. Rebuild the Actor after pushing code. Run with 3–5 records first.

The Actor geocodes each requested location once and retrieves its matching administrative boundary (GeoJSON Polygon/MultiPolygon) using Geoapify. Actual business coordinates are checked against the polygon before any website crawl/Hunter enrichment. Results can be filtered even when Google Maps suggests nearby communities.

**Without a Geoapify key**, only conservative text matching of business city, state, country and address is available. This excludes obviously out-of-area cities but **cannot reliably recognize boroughs or neighborhoods** whose city label differs from the parent municipality. The logs clearly indicate this fallback. An incomplete boundary dataset or a missing business coordinate can also cause fallback. No universal accuracy guarantee is possible.

Geoapify charges API credits for geocoding and geometries; inspect the provider's current plan. Approximate boundary geometry is used, so places at the very edge may need review.

## Important other behavior

- Hunter.io contact enrichment and preferred-email priority remain unchanged.
- Country-specific SME verification is a separate feature; businesses with no reliable employee-count evidence are still marked unknown.
- The filter works with multiple input locations, storing a separate boundary per location.
- `locationMethod` in results shows `boundary_polygon`, `address_fallback`, or `none`.
- Google Maps camera coordinates (`@lat,lng`) are **not** used as business coordinates; only selected place detail coordinates (`!3d..!4d..`) are trusted.
- With **Deep search** enabled, grid generation uses Geoapify's bounding box only if a key is present and geocoding returns a usable bbox; otherwise it performs standard text searches.

Official docs: https://apidocs.geoapify.com/docs/boundaries/ and https://apidocs.geoapify.com/docs/geocoding/forward-geocoding/

## Local testing

```bash
npm install
npm test
```

These changes were syntax-checked and dynamic location/SME unit tests passed. Live API integration has not been tested. To see the new Input fields, rebuild your Apify Actor after pushing this ZIP.
