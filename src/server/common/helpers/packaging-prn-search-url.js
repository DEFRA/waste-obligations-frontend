import { config } from '#/config/config.js'
import { absoluteServiceUrl } from '#/server/auth/azure-ad-b2c.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'

const SEARCH_PAGE = 'view-awaiting-acceptance'

function withoutTrailingSlashes(url) {
  let end = url.length
  while (end > 0 && url[end - 1] === '/') {
    end--
  }
  return url.slice(0, end)
}

function currentPageUrl(request) {
  try {
    return absoluteServiceUrl(
      request,
      `${request.path}${request.url?.search ?? ''}`
    )
  } catch {
    // Not a host this service answers on: Packaging keeps its own Back link
    return null
  }
}

/**
 * The Packaging PRN and PERN search, until it is rebuilt on this service.
 * Packaging opens it for the obligation year and in the user's language, and
 * links Back to the page the user came from (it only accepts allowed hosts).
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

  const returnUrl = currentPageUrl(request)
  if (returnUrl) {
    url.searchParams.set('returnUrl', returnUrl)
  }

  return url.href
}
