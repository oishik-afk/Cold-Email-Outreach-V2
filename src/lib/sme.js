/** Evidence-based company-size estimate; never a governmental MSME registration check. */
export function companySizeFromHunter(data, country = '') {
    const metrics = data?.metrics || {};
    const count = Number.isFinite(Number(metrics.employeesCount)) && Number(metrics.employeesCount) > 0 ? Number(metrics.employeesCount) : null;
    const bucket = String(metrics.employees || '').trim();
    let lower = count, upper = count;
    if (count == null && /^\d+\s*[-–]\s*\d+$/.test(bucket)) {
        [lower, upper] = bucket.split(/[-–]/).map(Number);
    } else if (count == null && /^\d+\+$/.test(bucket)) {
        lower = parseInt(bucket, 10); upper = null;
    }
    if (lower == null) return { businessSize: 'Unknown', employeeCount: null, employeeRange: bucket || null, sizeSource: null, sizeConfidence: 'unknown', smeProspect: 'Needs size research', msmeStatus: 'Not verified', msmeEvidence: 'No employee-size evidence returned' };
    const region = String(country).toLowerCase();
    // Canadian & US-style employee-count categories used for outreach segmentation only.
    // These are not India's investment/turnover-based MSME definitions.
    const maxSmall = 99, maxMedium = 499;
    const label = (low, high) => high != null && high <= 4 ? 'Micro' : high != null && high <= maxSmall ? 'Small' : low >= 100 && high != null && high <= maxMedium ? 'Medium' : low >= 500 ? 'Large' : 'Ambiguous range';
    const businessSize = label(lower, upper);
    const eligible = ['Micro', 'Small', 'Medium'].includes(businessSize);
    const countrySpecific = region === 'ca' || region === 'canada' || region === 'us' || region === 'usa' || region === 'united states';
    return { businessSize, employeeCount: count, employeeRange: bucket || (count != null ? String(count) : null), sizeSource: 'hunter_company_enrichment', sizeConfidence: count != null ? 'estimated_count' : 'published_range', smeProspect: countrySpecific && eligible ? 'Likely SME (third-party size)' : businessSize === 'Large' ? 'Likely large' : countrySpecific ? 'Needs size research' : 'Size found; local SME criteria not verified', msmeStatus: 'Not verified', msmeEvidence: `Hunter employee estimate: ${count ?? bucket}. Not official MSME certification${region.includes('india') || region === 'in' ? '; India requires investment and turnover evidence' : ''}.` };
}
export function applyCompanySize(site, company) {
    const size = companySizeFromHunter(company, company?.geo?.countryCode || '');
    return { ...(site || {}), companySizeData: size, companyEnrichment: company ? { name: company.name || null, industry: company.category?.industry || null, domain: company.domain || null } : null };
}
