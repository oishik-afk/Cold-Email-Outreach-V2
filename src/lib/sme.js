/** Canadian SME prospect classification based on paid employee counts.
 * Source: ISED Canada: small 1-99; medium 100-499; large 500+.
 * Website self-reports are not official verification.
 */
export function normalizeEmployees(value) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return { min: value, max: value };
    if (value && typeof value === 'object') {
        if ('value' in value) return normalizeEmployees(value.value);
        if ('min' in value || 'max' in value) return normalizeEmployees({ minValue: value.min, maxValue: value.max });
        if ('minValue' in value || 'maxValue' in value) {
            const min = Number(value.minValue ?? value.maxValue);
            const max = Number(value.maxValue ?? value.minValue);
            return Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max >= min ? { min, max } : null;
        }
    }
    const text = String(value ?? '').replace(/,/g, '').trim();
    if (/^\d+$/.test(text)) return normalizeEmployees(Number(text));
    const range = text.match(/^(\d+)\s*(?:-|to|–)\s*(\d+)$/i);
    if (range) return normalizeEmployees({ minValue: +range[1], maxValue: +range[2] });
    return null;
}

export function extractEmployeeEvidence($, pageUrl) {
    const claims = [];
    $('script[type="application/ld+json"]').each((_, el) => {
        let data;
        try { data = JSON.parse($(el).html() || '{}'); } catch { return; }
        const stack = [data];
        while (stack.length) {
            const obj = stack.pop();
            if (Array.isArray(obj)) { stack.push(...obj); continue; }
            if (!obj || typeof obj !== 'object') continue;
            const types = [obj['@type']].flat().map(String);
            if (types.some((t) => /^(Organization|Corporation|LocalBusiness|Company|NGO|ProfessionalService|Store|AutomotiveBusiness)$/i.test(t)) && obj.numberOfEmployees != null) {
                const count = normalizeEmployees(obj.numberOfEmployees);
                if (count) claims.push({ ...count, source: 'website_jsonld', sourceUrl: pageUrl });
            }
            if (obj['@graph']) stack.push(obj['@graph']);
        }
    });
    return claims;
}

export function assessSize(evidence = null, country = 'Canada') {
    const base = { msmeStatus: 'Not verified', businessSize: 'Unknown', msmeEvidence: 'No reliable company-wide employee count found',
        employeeCountMin: null, employeeCountMax: null, employeeCountSource: null, smeProspectStatus: 'Needs size research' };
    if (!evidence) return base;
    const range = normalizeEmployees(evidence);
    if (!range) return base;
    const source = evidence.source || 'user_supplied';
    if (!/canada/i.test(String(country || 'Canada'))) return { ...base, msmeEvidence: 'Employee count present; country-specific rules not configured', employeeCountMin: range.min, employeeCountMax: range.max, employeeCountSource: source };
    let label = 'Unknown';
    let prospect = 'Needs size research';
    if (range.min >= 1 && range.max <= 99) { label = 'Small (1-99 employees)'; prospect = 'SME candidate - employee evidence'; }
    else if (range.min >= 100 && range.max <= 499) { label = 'Medium (100-499 employees)'; prospect = 'SME candidate - employee evidence'; }
    else if (range.min >= 500) { label = 'Large (500+ employees)'; prospect = 'Not SME - employee evidence'; }
    else if (range.min >= 1 && range.max <= 499) { label = 'SME (1-499 employees)'; prospect = 'SME candidate - employee evidence'; }
    else if (range.max === 0) { label = 'No paid employees'; prospect = 'Not classified as employer SME'; }
    return { ...base, businessSize: label, employeeCountMin: range.min, employeeCountMax: range.max,
        employeeCountSource: source, smeProspectStatus: prospect,
        msmeEvidence: `Employee count ${range.min}-${range.max} reported by ${source}${evidence.sourceUrl ? ` (${evidence.sourceUrl})` : ''}; unverified` };
}
