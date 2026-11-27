/**
 * Location-independent business geofencing.
 *
 * If a Geoapify key is configured, resolve EACH user-supplied place once and
 * fetch its matching administrative boundary as GeoJSON. Compare Google Maps
 * business coordinates with the polygon, not distance from the place centre.
 *
 * Without a boundary, fall back to conservative city/state/country field
 * matching. Unknown places are excluded, rather than silently returning
 * businesses from a nearby metropolitan area.
 *
 * Geometry source with a key: https://apidocs.geoapify.com/docs/boundaries/
 */

export const normalizePlaceName = (s) => String(s || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');

const finite = (x) => x !== null && x !== undefined && x !== '' && Number.isFinite(Number(x));

function pointOnSegment(px, py, x1, y1, x2, y2) {
    const cross = (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1);
    if (Math.abs(cross) > 1e-9) return false;
    return px >= Math.min(x1, x2) - 1e-9 && px <= Math.max(x1, x2) + 1e-9
        && py >= Math.min(y1, y2) - 1e-9 && py <= Math.max(y1, y2) + 1e-9;
}

/** Ray casting, coordinates always [longitude, latitude]. */
function inRing(lon, lat, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if (pointOnSegment(lon, lat, xi, yi, xj, yj)) return true;
        if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

function insidePolygon(lon, lat, rings) {
    return Array.isArray(rings) && rings.length > 0 && inRing(lon, lat, rings[0])
        && rings.slice(1).every((hole) => !inRing(lon, lat, hole));
}

export function pointInGeometry(lon, lat, geometry) {
    if (!finite(lon) || !finite(lat) || !geometry) return false;
    const x = Number(lon), y = Number(lat);
    if (geometry.type === 'Polygon') return insidePolygon(x, y, geometry.coordinates);
    if (geometry.type === 'MultiPolygon') return geometry.coordinates.some((polygon) => insidePolygon(x, y, polygon));
    return false;
}

function unwrapGeometry(geojson) {
    if (!geojson) return null;
    if (['Polygon', 'MultiPolygon'].includes(geojson.type)) return geojson;
    if (geojson.type === 'Feature') return unwrapGeometry(geojson.geometry);
    if (geojson.type === 'FeatureCollection') return unwrapGeometry(geojson.features?.[0]);
    return null;
}

function placeParts(location) {
    return String(location || '').split(',').map((s) => normalizePlaceName(s)).filter(Boolean);
}

// Controlled text fallback; deliberately no city-name hardcoding or broad
// substring matching on street names (e.g. "Toronto Road" is not Toronto).
function matchAddress(place, requestedLocation) {
    const parts = placeParts(requestedLocation);
    const city = normalizePlaceName(place.city);
    const state = normalizePlaceName(place.state);
    const country = normalizePlaceName(place.countryCode || place.country);
    const addressParts = String(place.address || '').split(',').map(normalizePlaceName).filter(Boolean);
    if (!parts.length) return false;
    const target = parts[0];
    if (parts.length === 1) return [city, state, country].includes(target) || addressParts.slice(-3).includes(target);
    const cityOrRegion = [city, state, country].includes(target) || addressParts.slice(-3).includes(target);
    if (!cityOrRegion) return false;
    // Additional qualifiers must not contradict the address. Some Maps listings
    // omit country/state; absence is not proof of a match, but a conflict is a no.
    const rest = new Set([...addressParts.slice(-3), city, state, country]);
    const qualifiers = parts.slice(1);
    const knownQualifier = qualifiers.some((q) => rest.has(q));
    if (!knownQualifier && (state || country || addressParts.length > 2)) {
        // "ON" vs "Ontario" cannot be reliably matched without a geo provider.
        // Allow only the exact primary locality, don't invent city aliases.
        return city === target || state === target || country === target;
    }
    return true;
}

/**
 * Accept either a string or a resolved location object.
 * In boundary mode, listings with missing business coordinates are checked
 * against address fields; no viewport/camera coordinates are used.
 */
export function evaluateLocation(place, requestedLocation, mode = 'city_only') {
    if (mode === 'any') return { locationMatched: true, locationReason: 'Location filtering disabled', locationMethod: 'none' };
    const resolved = typeof requestedLocation === 'string'
        ? { query: requestedLocation } : (requestedLocation || {});
    if (!resolved.query) return { locationMatched: false, locationReason: 'No target location', locationMethod: 'none' };

    const geometry = unwrapGeometry(resolved.geometry);
    if (geometry && finite(place.lat) && finite(place.lng)) {
        const matched = pointInGeometry(place.lng, place.lat, geometry);
        return { locationMatched: matched, locationReason: matched ? 'Within requested administrative boundary' : 'Outside requested administrative boundary', locationMethod: 'boundary_polygon' };
    }
    // If the boundary was configured but coords are unavailable, do not
    // classify a nearby suburb using the centroid of the Google Maps viewport.
    const matched = matchAddress(place, resolved.query);
    return { locationMatched: matched,
        locationReason: matched ? 'Locality matched by address (polygon unavailable for listing)' : 'Outside requested locality or insufficient address evidence',
        locationMethod: 'address_fallback' };
}

async function fetchJson(url, fetchImpl) {
    const response = await fetchImpl(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Location API HTTP ${response.status}`);
    return response.json();
}

/**
 * Geoapify geocoding + administrative-boundary lookup (two calls per input
 * location, not one per business). A reusable cache is supplied by the Actor.
 * See Geoapify Geocoding and Boundaries API docs for credit usage.
 */
export async function resolveTargetLocation(query, { apiKey, cache = {}, fetchImpl = fetch, log = console } = {}) {
    const key = normalizePlaceName(query);
    if (!key) throw new Error('A location must be specified');
    if (cache[key]?.query === query) return cache[key];
    const fallback = { query, geometry: null, box: null, resolution: 'address_fallback' };
    if (!apiKey) {
        log.warning?.(`No Geoapify API key: checking "${query}" by address fields only; municipal boundary cannot be verified.`);
        return fallback;
    }
    try {
        const qurl = new URL('https://api.geoapify.com/v1/geocode/search');
        qurl.searchParams.set('text', query);
        qurl.searchParams.set('format', 'geojson');
        qurl.searchParams.set('limit', '5');
        qurl.searchParams.set('apiKey', apiKey);
        const geocoded = await fetchJson(qurl, fetchImpl);
        const first = geocoded.features?.find((f) => f.properties?.place_id && f.properties?.rank?.confidence !== 0);
        if (!first) throw new Error('Geocoder did not return a resolvable place');
        const bbox = first.bbox;
        const box = Array.isArray(bbox) && bbox.length === 4 ? {
            west: bbox[0], south: bbox[1], east: bbox[2], north: bbox[3],
            lat: first.properties.lat, lng: first.properties.lon, displayName: first.properties.formatted || query,
        } : null;

        const burl = new URL('https://api.geoapify.com/v1/boundaries/part-of');
        burl.searchParams.set('id', first.properties.place_id);
        burl.searchParams.set('boundaries', 'administrative');
        burl.searchParams.set('geometry', 'geometry_1000');
        burl.searchParams.set('apiKey', apiKey);
        const boundaries = await fetchJson(burl, fetchImpl);
        const target = placeParts(query)[0];
        const matches = (boundaries.features || []).filter((feature) => {
            const p = feature.properties || {};
            const candidates = [p.name, p.name_en];
            return candidates.some((v) => normalizePlaceName(v) === target) && unwrapGeometry(feature.geometry);
        });
        if (!matches.length) throw new Error(`No administrative polygon named "${target}" returned`);
        // Prefer the smallest matching boundary (city over an equally named region).
        // This is an approximation if multiple same-name administrative polygons exist.
        const preferred = matches.sort((a, b) => (a.properties?.rank?.importance ?? 0) - (b.properties?.rank?.importance ?? 0))[0];
        const out = { query, geometry: preferred.geometry, box, resolution: 'boundary_polygon', boundaryName: preferred.properties?.name || target };
        cache[key] = out;
        return out;
    } catch (err) {
        log.warning?.(`Boundary lookup failed for "${query}": ${err.message}. Using conservative address matching.`);
        return fallback;
    }
}
