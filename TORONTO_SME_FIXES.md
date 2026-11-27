# Toronto and SME targeting update

## Why the previous results contained GTA businesses
Google Maps searches are proximity based. This build checks the actual listing address **before** visiting websites or Hunter. With `locationMode=city_only`, Toronto includes its amalgamated neighbourhoods (North York, Scarborough, Etobicoke, York, East York), and excludes Brampton, Hamilton, Mississauga, Vaughan, etc. Listings without enough address evidence are excluded. Downtown mode is an approximate label-based filter only.

## What "Warm" used to mean
A **marketing gap score** of 35-54, not prior engagement. This version displays **Low opportunity / Medium opportunity / High opportunity**. Scores do not mean an interested customer.

## SME qualification
Canadian employer SME definitions: small 1-99, medium 100-499, large 500+ paid employees. Sources: Innovation, Science and Economic Development Canada, Key Small Business Statistics 2025.

The crawler now extracts `Organization.numberOfEmployees` from website JSON-LD when available; this is company-reported evidence, NOT official certification. Records without evidence stay **Unknown / Needs size research**, and can be included as candidates with `smeFilter=exclude_large`. `smeFilter=evidence_only` retains only records with website employee count evidence that fits 1-499. It can return zero results, and does not prove registration. For verified business size at scale, connect a licensed company-enrichment source (and perform legally appropriate checks).

## Inputs
- `locationMode`: `city_only` (default), `downtown_only` (approximate), or `any` (GTA-inclusive)
- `smeFilter`: `exclude_large` (default), `evidence_only`, or `all`

## Caveat
Google Maps presents city names and addresses, not guaranteed municipal boundary coordinates. Location matching is conservative and address-based; ambiguous listings are skipped, and geocoding/official city polygon verification is the next upgrade for higher accuracy.

## Business type and supporting employee evidence
`categoryMatchMode=strict` prevents taxi/limousine results being treated as car-rental leads. This is a heuristic rule for common specific categories. `categoryMatchMode=any` disables it.

`employeeEvidenceOverrides` lets you provide externally researched employee counts keyed by website domain or exact business name. Example: `{ "business.ca": { "min": 10, "max": 20, "source": "company_report", "sourceUrl": "https://business.ca/about" } }`. These are unverified prospect classifications even when company-reported.
