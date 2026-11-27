/** Conservative, country-independent address filtering; no hardcoded city names. */
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function matchRequestedLocation(place, requested, mode = 'city') {
    if (mode === 'off') return { keep: true, method: 'disabled', reason: null };
    const pieces = String(requested || '').split(',').map(norm).filter(Boolean);
    const target = pieces[0];
    if (!target) return { keep: true, method: 'unknown', reason: 'empty_target' };
    const addr = norm(place.address);
    const city = norm(place.city);
    // Exact word boundary avoids matching 'York' in 'New York'.
    const contains = (full, item) => full === item || (` ${full} `).includes(` ${item} `);
    if (contains(addr, target) || contains(city, target)) return { keep: true, method: 'address', reason: null };
    // If known city and target differ, we can confidently reject only if the city is present in the address.
    if (city && addr && contains(addr, city) && city !== target && mode === 'city' && !/^(north|south|east|west|central|downtown)\s/.test(city)) return { keep: false, method: 'address', reason: 'different_city' };
    // Without official polygons, do not manufacture certainty or discard possible neighbourhoods.
    return { keep: true, method: 'unverified', reason: 'location_not_confirmed' };
}
