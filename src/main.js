/**
 * Google Maps Cold-Lead Scraper (custom build — no Apify Store actors).
 *
 * Stage 1  PlaywrightCrawler  → Google Maps search + place pages
 * Stage 2  CheerioCrawler     → each business website (home + about/team/contact pages)
 * Stage 2.5 Hunter.io         → website domain → Domain Search (+ Email Finder for owners)
 * Stage 3  Merge + score      → one clean, CSV-ready lead per business in the dataset
 */
import { Actor, log } from 'apify';
import { PlaywrightCrawler } from 'crawlee';
import { createMapsRouterHandlers, searchUrl, LABELS } from './maps.js';
import { geocode, buildGrid } from './lib/geo.js';
import { crawlWebsites } from './lib/siteCrawler.js';
import { buildLead, passesFilters } from './lib/output.js';
import { enrichWithHunter, HunterClient, domainForHunter } from './lib/hunter.js';
import { applyCompanySize } from './lib/sme.js';
import { matchRequestedLocation } from './lib/locationMatch.js';
import { matchBusinessType } from './lib/targeting.js';

await Actor.init();

const raw = (await Actor.getInput()) ?? {};
const input = {
    searchTerms: raw.searchTerms?.filter(Boolean) ?? [],
    locations: raw.locations?.filter(Boolean) ?? [],
    maxPlacesPerSearch: raw.maxPlacesPerSearch ?? 40,
    deepSearch: raw.deepSearch ?? false,
    gridSize: raw.gridSize ?? 3,
    language: raw.language || 'en',
    skipClosedPlaces: raw.skipClosedPlaces ?? true,
    scrapeWebsites: raw.scrapeWebsites ?? true,
    maxPagesPerWebsite: raw.maxPagesPerWebsite ?? 4,
    onlyWithEmail: raw.onlyWithEmail ?? false,
    onlyWithoutWebsite: raw.onlyWithoutWebsite ?? false,
    minLeadScore: raw.minLeadScore ?? 0,
    maxRating: raw.maxRating ?? null,
    excludeKeywords: raw.excludeKeywords ?? [],
    maxConcurrency: raw.maxConcurrency ?? 4,
    websiteMaxConcurrency: raw.websiteMaxConcurrency ?? 10,
    headless: raw.headless ?? true,
    hunterApiKey: raw.hunterApiKey || process.env.HUNTER_API_KEY || null,
    hunterMode: raw.hunterMode || 'always', // off | fallback | always
    hunterFindOwnerEmail: raw.hunterFindOwnerEmail ?? true,
    hunterLimit: raw.hunterLimit ?? 100,
    hunterMaxEmails: raw.hunterMaxEmails ?? 100,
    discoveryMultiplier: raw.discoveryMultiplier ?? 4,
    locationMode: raw.locationMode ?? 'city',
    categoryMatchMode: raw.categoryMatchMode ?? 'relevant',
    hunterCompanyEnrichment: raw.hunterCompanyEnrichment ?? true,
    maxCompanyLookups: raw.maxCompanyLookups ?? 20,
};
if (input.hunterMode !== 'off' && !input.hunterApiKey) {
    log.warning('No Hunter API key provided (input "hunterApiKey" or env HUNTER_API_KEY) — Hunter enrichment is off.');
    input.hunterMode = 'off';
}

if (!input.searchTerms.length || !input.locations.length) {
    throw new Error('Please provide at least one search term (e.g. "dentist") and one location (e.g. "Toronto, ON").');
}

const proxyConfiguration = await Actor.createProxyConfiguration(raw.proxyConfiguration ?? { useApifyProxy: true });

// Persisted state survives migrations / resurrected runs.
const state = await Actor.useState('LEADS_STATE', {
    seen: {}, // placeKey -> true
    enqueued: {}, // searchKey -> number of places enqueued
    places: {}, // placeKey -> place data
    sitePages: {}, // placeKey -> [page extraction]
    pushed: {}, // placeKey -> true
    hunterCache: {}, // domain -> Hunter result (never pay twice for a domain)
    stats: { places: 0, pushed: 0, filtered: 0, closed: 0,
        outsideLocation: 0, wrongBusinessType: 0, locationUnverified: 0,
        stoppedAtTarget: 0, candidates: 0, companyLookups: 0 },
});

// Each term/location pair has its own requested number of eligible businesses.
const savedPerSearch = {};
const searchKeyFor = (place) => `${place.searchTerm}|${place.searchLocation}`.toLowerCase();
async function pushLead(place, site) {
    if (state.pushed[place.placeKey]) return;
    const key = searchKeyFor(place);
    if ((savedPerSearch[key] || 0) >= input.maxPlacesPerSearch) return;
    const lead = buildLead(place, site, { searchTerm: place.searchTerm, location: place.searchLocation });
    if (!passesFilters(lead, input)) { state.stats.filtered += 1; return; }
    await Actor.pushData(lead);
    state.pushed[place.placeKey] = true;
    savedPerSearch[key] = (savedPerSearch[key] || 0) + 1;
    state.stats.pushed += 1;
}

// ---------------- Stage 1: Google Maps ----------------
const handlers = createMapsRouterHandlers({
    state,
    input,
    onPlace: async (place, { term, location }) => {
        if (state.places[place.placeKey]) return;
        if (input.skipClosedPlaces && (place.permanentlyClosed || place.temporarilyClosed)) {
            state.stats.closed += 1;
            return;
        }
        const locationResult = matchRequestedLocation(place, location, input.locationMode);
        const categoryResult = matchBusinessType(term, place, input.categoryMatchMode);
        if (!locationResult.keep) { state.stats.outsideLocation += 1; return; }
        if (!categoryResult.keep) { state.stats.wrongBusinessType += 1; return; }
        if (locationResult.method === 'unverified') state.stats.locationUnverified += 1;
        place.locationMatch = locationResult.method === 'address' ? 'Address matched' : 'Unverified — check manually';
        place.locationMethod = locationResult.method;
        place.categoryMatch = categoryResult.reason;
        place.searchTerm = term;
        place.searchLocation = location;
        state.places[place.placeKey] = place;
        state.stats.places += 1;
        log.info(`✓ ${place.name} | ${place.phone ?? 'no phone'} | ${place.website ?? 'NO WEBSITE'}`);
        await Actor.setStatusMessage(`Maps: ${state.stats.places} businesses scraped`);
        // Save only after discovery, so each term/location can meet its target first.
    },
});

const startRequests = [];
for (const term of input.searchTerms) {
    for (const location of input.locations) {
        const searchKey = `${term}|${location}`.toLowerCase();
        if (input.deepSearch) {
            const box = await geocode(location);
            if (box) {
                const { cells, zoom } = buildGrid(box, input.gridSize);
                log.info(`Deep search "${term}" in ${box.displayName}: ${cells.length} grid cells @ zoom ${zoom}`);
                cells.forEach((c, i) => startRequests.push({
                    url: searchUrl({ term, lat: c.lat, lng: c.lng, zoom, language: input.language }),
                    uniqueKey: `search:${searchKey}:${i}`,
                    label: LABELS.SEARCH,
                    userData: { term, location, searchKey, cell: `${i + 1}/${cells.length}` },
                }));
                continue;
            }
        }
        startRequests.push({
            url: searchUrl({ term, location, language: input.language }),
            uniqueKey: `search:${searchKey}`,
            label: LABELS.SEARCH,
            userData: { term, location, searchKey },
        });
    }
}

const mapsCrawler = new PlaywrightCrawler({
    proxyConfiguration,
    maxConcurrency: input.maxConcurrency,
    maxRequestRetries: 3,
    requestHandlerTimeoutSecs: 300,
    navigationTimeoutSecs: 90,
    headless: input.headless,
    launchContext: {
        launchOptions: {
            args: [`--lang=${input.language}`],
            // Only used for local runs outside the Apify base image
            ...(process.env.CHROME_EXECUTABLE_PATH ? { executablePath: process.env.CHROME_EXECUTABLE_PATH } : {}),
        },
    },
    browserPoolOptions: { useFingerprints: true },
    preNavigationHooks: [
        async ({ page }) => {
            await page.context().addCookies([
                // Pre-accept the EU cookie consent so we land directly on Maps
                { name: 'SOCS', value: 'CAESHAgBEhJnd3NfMjAyNDAxMDEtMF9SQzEaAmVuIAEaBgiA_LyuBg', domain: '.google.com', path: '/' },
                { name: 'CONSENT', value: 'YES+cb', domain: '.google.com', path: '/' },
            ]).catch(() => {});
            await page.setExtraHTTPHeaders({ 'Accept-Language': `${input.language},en;q=0.8` });
            await page.route(/\.(png|jpe?g|gif|webp|woff2?|ttf|mp4)(\?|$)/i, (r) => r.abort());
        },
    ],
    requestHandler: async (ctx) => handlers[ctx.request.label](ctx),
    failedRequestHandler: async ({ request }, err) => {
        log.error(`Failed ${request.label} ${request.url}: ${err.message}`);
    },
});

log.info(`Starting Google Maps stage with ${startRequests.length} search request(s).`);
await mapsCrawler.run(startRequests);
log.info(`Maps stage done: ${state.stats.places} businesses (${state.stats.closed} closed skipped).`);

// ---------------- Stages 2/2.5/3: selected candidates, enrichment and output ----------------
// Scan more candidates than the requested count, but enrich only a bounded pool.
const ordered = Object.values(state.places);
state.stats.candidates = ordered.length;
const selected = [];
const selectedPerSearch = {};
for (const place of ordered) {
    const key = searchKeyFor(place);
    const cap = Math.ceil(input.maxPlacesPerSearch * input.discoveryMultiplier); // include additional candidates if earlier ones lack email or fail score filters
    if ((selectedPerSearch[key] || 0) >= cap) continue;
    // Pre-enrichment cheap filters (do not reject email/score-dependent leads yet).
    if (input.onlyWithoutWebsite && place.website) { state.stats.filtered += 1; continue; }
    if (input.maxRating && place.rating != null && place.rating > input.maxRating) { state.stats.filtered += 1; continue; }
    if (input.excludeKeywords?.some((kw) => kw && `${place.name} ${place.category}`.toLowerCase().includes(String(kw).toLowerCase()))) {
        state.stats.filtered += 1; continue;
    }
    selectedPerSearch[key] = (selectedPerSearch[key] || 0) + 1;
    selected.push(place);
}
const withSite = selected.filter((p) => p.website && input.scrapeWebsites);
let enriched = {};
if (withSite.length) {
    await Actor.setStatusMessage(`Enriching ${withSite.length} business websites...`);
    enriched = await crawlWebsites(withSite, {
        proxyConfiguration,
        maxPagesPerWebsite: input.maxPagesPerWebsite,
        maxConcurrency: input.websiteMaxConcurrency,
        store: state.sitePages,
    });
    if (input.hunterMode !== 'off') {
        const res = await enrichWithHunter(withSite, enriched, {
            apiKey: input.hunterApiKey,
            mode: input.hunterMode,
            findOwnerEmail: input.hunterFindOwnerEmail,
            limit: input.hunterLimit,
            maxEmails: input.hunterMaxEmails,
            cache: state.hunterCache,
            log,
        });
        enriched = res.sites;
        state.stats.hunter = res.stats;
    }
    if (input.hunterCompanyEnrichment && input.hunterApiKey && input.maxCompanyLookups > 0) {
        const client = new HunterClient({ apiKey: input.hunterApiKey, log });
        state.companyCache ||= {};
        let calls = 0;
        for (const place of withSite) {
            const domain = domainForHunter(enriched[place.placeKey]?.audit?.finalUrl) || domainForHunter(place.website);
            if (!domain) continue;
            const cacheKey = `company:${domain}`;
            if (!(cacheKey in state.companyCache)) {
                if (calls >= input.maxCompanyLookups || client.disabled) break;
                const company = await client.companyEnrichment(domain);
                // Cache unknown only if API access has not been disabled.
                if (!client.disabled) state.companyCache[cacheKey] = company;
                calls++;
            }
            if (cacheKey in state.companyCache) {
                enriched[place.placeKey] = applyCompanySize(enriched[place.placeKey], state.companyCache[cacheKey]);
            }
        }
        state.stats.companyLookups = calls;
        state.stats.companyEnrichmentDisabled = client.disabled || null;
    }
}
for (const place of selected) {
    await pushLead(place, enriched[place.placeKey] || null);
}
state.stats.stoppedAtTarget = Object.values(savedPerSearch).filter((n) => n === input.maxPlacesPerSearch).length;
state.stats.perSearch = savedPerSearch;

const summary = { ...state.stats, finishedAt: new Date().toISOString(), input: { ...input, hunterApiKey: input.hunterApiKey ? '***' : null } };
await Actor.setValue('RUN_SUMMARY', summary);
log.info(`Diagnostics: ${state.stats.candidates} discovered and eligible; rejected ${state.stats.outsideLocation} other-city, ${state.stats.wrongBusinessType} wrong-type; ${state.stats.locationUnverified} location-uncertain; ${state.stats.pushed} saved.`);
for (const term of input.searchTerms) for (const location of input.locations) {
    const key = `${term}|${location}`.toLowerCase();
    const got = savedPerSearch[key] || 0;
    if (got < input.maxPlacesPerSearch) log.warning(`Only ${got}/${input.maxPlacesPerSearch} eligible leads for ${term} in ${location}; Google Maps candidate pool or post-enrichment filters exhausted. Try deep search or increase discoveryMultiplier.`);
}
await Actor.setStatusMessage(`Done: ${state.stats.pushed} leads saved (${state.stats.filtered} filtered out, ${state.stats.closed} closed skipped).`, { isStatusMessageTerminal: true });
log.info('Summary', summary);
await Actor.exit();
