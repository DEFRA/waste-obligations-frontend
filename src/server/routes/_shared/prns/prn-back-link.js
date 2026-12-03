import { resolveBackLinkHref } from '#/server/common/helpers/navigation/back-link.js'
import { packagingPrnSearchUrl } from '#/server/common/helpers/packaging-prn-search-url.js'

// The Packaging PRN and PERN search marks the links to a note's page here.
const FROM_PACKAGING_SEARCH = 'search'

/**
 * Where a PRN or PERN page's Back link goes: the Packaging search, for the
 * year, when the note was opened from it; otherwise wherever the user came from
 * on this service, or the PRNs list.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {object} options
 * @param {number} options.year         The year the page is for.
 * @param {string} options.fallbackUrl  The PRNs list for that year.
 * @returns {string}
 */
export function prnPageBackLink(request, { year, fallbackUrl }) {
  if (request.query.from === FROM_PACKAGING_SEARCH) {
    // The search has no way back to the note.
    return packagingPrnSearchUrl(request, { year, returnHere: false })
  }
  return resolveBackLinkHref(request, { fallbackUrl })
}
