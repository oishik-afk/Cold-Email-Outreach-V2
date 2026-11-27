/** Avoid Google Maps returning adjacent categories for highly specific searches. */
const GROUPS = [
    { query: /\b(car|auto|vehicle)\s*(rental|hire)s?\b/i,
      category: /\b(car|auto|automobile|vehicle|van|truck)\s*(rental|hire)\b|rental car/i },
    { query: /\b(dentist|dental|orthodont)\b/i, category: /dentist|dental|orthodont|periodont|endodont/i },
    { query: /\b(taxi|cab|limousine)\b/i, category: /taxi|cab service|limousine/i },
    { query: /\b(home renovation|home remodeling|home remodelling)\b/i,
      category: /renovat|remodel|contractor|home builder|construction|kitchen|bathroom/i },
];
export function evaluateCategory(category, searchTerm, mode = 'strict') {
    if (mode === 'any') return { categoryMatched: true, categoryReason: 'Category check disabled' };
    const group = GROUPS.find((g) => g.query.test(String(searchTerm || '')));
    if (!group) return { categoryMatched: true, categoryReason: 'No specialised category restriction for search term' };
    const match = group.category.test(String(category || ''));
    return { categoryMatched: match, categoryReason: match ? 'Requested business type' : 'Unrelated Google Maps category' };
}
