/** Keep category matching independent of the selected city or region. */
export function matchBusinessType(term, place, mode = 'relevant') {
    if (mode === 'off') return { keep: true, reason: 'disabled' };
    const query = String(term || '').toLowerCase();
    const category = String(place.category || '').toLowerCase();
    const name = String(place.name || '').toLowerCase();
    const corpus = `${category} ${name}`;
    const rental = /\b(car|auto|vehicle|truck|van)\s*(rentals?|hire|leasing)\b|\brent\s*(a|an)?\s*(car|vehicle)\b|\bcab rental\b/i;
    const serviceRental = /\b(rental|rentals|rent|hire|leasing)\b/i;
    const vehicle = /\b(car|auto|vehicle|truck|van|cab)\b/i;
    if (rental.test(query) || (serviceRental.test(query) && vehicle.test(query))) {
        if (/\b(taxi|limousine|limo|chauffeur|cab service|airport transfer|ride.?hail)\b/.test(category)) return { keep: false, reason: 'taxi_not_car_rental' };
        const ok = /\b(car|auto|vehicle|truck|van|cab)\b/.test(corpus) && /\b(rental|rentals|rent|hire|leasing)\b/.test(corpus);
        // Name can be 'XYZ Rent A Car' while the category is generic.
        return { keep: ok, reason: ok ? 'rental_match' : 'not_car_rental' };
    }
    // Other industries: do not reject uncertain Google Maps categories using guesswork.
    return { keep: true, reason: 'general_search' };
}
