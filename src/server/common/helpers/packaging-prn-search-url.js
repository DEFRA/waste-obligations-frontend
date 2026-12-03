import { config } from '#/config/config.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'

const SEARCH_PAGE = 'view-awaiting-acceptance'

function withoutTrailingSlashes(url) {
  let end = url.length
  while (end > 0 && url[end - 1] === '/') {
    end--
  }
  return url.slice(0, end)
}

/**
 * The Packaging PRN and PERN search, until it is rebuilt on this service.
 * Packaging opens it for the obligation year and in the user's language.
 *
 * @param {import('@hapi/hapi').Request} request
 * @param {object} [options]
 * @param {number} [options.year]  The obligation year the user is looking at.
 * @returns {string}
 */
export function packagingPrnSearchUrl(request, { year } = {}) {
  const homeUrl = withoutTrailingSlashes(config.get('eprPackaging.homeUrl'))
  const url = new URL(`${homeUrl}/${SEARCH_PAGE}`)

  if (year) {
    url.searchParams.set('year', String(year))
  }
  if (getLocale(request) === 'cy') {
    url.searchParams.set('lang', 'cy')
  }

  return url.href
}
