/**
 * Builds the final flat, CSV-friendly lead record (same shape in V1 and V2).
 */
import { emailType } from './websiteExtract.js';
import { scoreLead } from './scoring.js';
import { classifyIndustry } from './industry.js';
import { assessSize } from './sme.js';
import { evaluateLocation } from './locationFilter.js';
import { evaluateCategory } from './categoryFilter.js';
import { selectPrimaryEmail } from './emailPriority.js';

export function buildLead(place, site, ctx = {}) {
    const employeeEvidence = ctx.employeeEvidence || site?.employeeEvidence || null;
    const categoryCheck = evaluateCategory(place.category, ctx.searchTerm || place.searchTerm, ctx.categoryMatchMode || 'strict');
    const locationCheck = evaluateLocation(place, ctx.resolvedLocation || ctx.location || place.searchLocation, ctx.locationMode || 'city_only');
    const owner = place.owner || site?.owner || null;
    const emails = [...new Set([owner?.email, ...(site?.emails || []), ...(place.emails || [])].filter(Boolean).map((v) => String(v).toLowerCase().trim()))];
    const hunterContacts = site?.hunterContacts || [];
    const contacts = emails.map((email) => {
        const hunter = hunterContacts.find((p) => p.email === email);
        return { email, source: site?.emailSources?.[email] || (hunter ? 'hunter' : 'website'),
            type: hunter?.type || emailType(email), name: hunter?.name || (owner?.email?.toLowerCase() === email ? owner.name : null) || null,
            title: hunter?.position || (owner?.email?.toLowerCase() === email ? owner.title : null) || null,
            decisionMaker: hunter?.decisionMaker === true, status: hunter?.verification || null,
            confidence: hunter?.confidence ?? null, provenance: hunter?.provenance || null };
    });
    const { email: primaryEmail, priority: emailPriority } = selectPrimaryEmail(contacts, owner);

    const lead = {
        businessName: place.name || null,
        category: place.category || null,
        ...classifyIndustry(place.category, ctx.searchTerm || place.searchTerm),
        ...assessSize(employeeEvidence, 'Canada'),
        ...locationCheck,
        ...categoryCheck,
        address: place.address || null,
        city: place.city || null,
        state: place.state || null,
        postalCode: place.postalCode || null,
        country: place.countryCode || null,
        phone: place.phone || site?.phones?.[0] || null,
        email: primaryEmail,
        emailType: primaryEmail ? emailType(primaryEmail) : null,
        emailSource: primaryEmail ? (contacts.find((c) => c.email === primaryEmail)?.source || 'website') : null,
        emailPriority,
        allEmails: emails.join(', ') || null,
        emailCount: emails.length,
        emailAddresses: emails,
        emailContacts: contacts,
        ownerName: owner?.name || null,
        ownerTitle: owner?.title || null,
        ownerEmail: owner?.email || null,
        ownerLinkedIn: owner?.linkedin || null,
        ownerEmailStatus: owner?.emailStatus || null,
        ownerSource: owner?.source || null,
        ownerConfidence: owner?.confidence ?? null,
        ownerStatus: owner?.name ? 'identified' : 'not_found',
        otherDecisionMakers: [...(place.otherContacts || []), ...(site?.ownerCandidates || [])]
            .filter((c) => c.name && c.name !== owner?.name && c.source !== 'email-address')
            .map((c) => [c.name, c.title, c.email].filter(Boolean).join(' – '))
            .filter((v, i, arr) => arr.indexOf(v) === i)
            .slice(0, 5)
            .join(' | ') || null,
        possibleNamedContacts: (site?.ownerCandidates || []).filter((c) => c.source === 'email-address').map((c) => c.name).join(' | ') || null,
        website: place.website || null,
        googleMapsUrl: place.url || null,
        rating: place.rating ?? null,
        reviewsCount: place.reviewsCount ?? null,
        isClaimed: place.isClaimed ?? null,
        priceLevel: place.priceLevel || null,
        openingHours: place.openingHours || null,
        facebook: site?.socials?.facebook || place.facebook || null,
        instagram: site?.socials?.instagram || place.instagram || null,
        linkedin: site?.socials?.linkedin || place.linkedin || null,
        twitter: site?.socials?.twitter || place.twitter || null,
        youtube: site?.socials?.youtube || place.youtube || null,
        tiktok: site?.socials?.tiktok || place.tiktok || null,
        emailPattern: site?.hunter?.pattern || null,
        hunterResults: site?.hunter?.resultsCount ?? null,
        hunterAvailableResults: site?.hunter?.availableResults ?? null,
        hunterTruncated: site?.hunter?.truncated ?? false,
        websiteAudit: site?.audit || null,
        latitude: place.lat ?? null,
        longitude: place.lng ?? null,
        placeId: place.placeId || null,
        searchTerm: ctx.searchTerm || place.searchTerm || null,
        searchLocation: ctx.location || place.searchLocation || null,
        scrapedAt: new Date().toISOString(),
    };
    return { ...lead, ...scoreLead(lead) };
}

export function passesFilters(lead, input) {
    if (input.locationMode !== 'any' && !lead.locationMatched) return false;
    if (input.categoryMatchMode !== 'any' && !lead.categoryMatched) return false;
    if (input.smeFilter === 'evidence_only' && lead.smeProspectStatus !== 'SME candidate - employee evidence') return false;
    if (input.smeFilter === 'exclude_large' && lead.smeProspectStatus === 'Not SME - employee evidence') return false;
    if (input.onlyWithEmail && !lead.email) return false;
    if (input.onlyWithoutWebsite && lead.website) return false;
    if (input.minLeadScore && lead.leadScore < input.minLeadScore) return false;
    if (input.maxRating && lead.rating != null && lead.rating > input.maxRating) return false;
    if (input.excludeKeywords?.length) {
        const hay = `${lead.businessName} ${lead.category}`.toLowerCase();
        if (input.excludeKeywords.some((k) => k && hay.includes(k.toLowerCase()))) return false;
    }
    return true;
}
