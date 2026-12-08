import { config } from '#/config/config.js'
import { isSafeReturnPath } from '#/config/paths.js'
import { isPublicPath } from '#/server/auth/public-paths.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import {
  getForwardedPrefix,
  withForwardedPrefix
} from '#/server/common/helpers/proxy/forwarded-prefix.js'
import {
  getNavigationHistoryState,
  isBlockedNavigationPath,
  removeStoredNavigationPath,
  setStoredNavigationPreviousUrl
} from './navigation-history-store.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'

const PACKAGING_HOME_URL_CONFIG_KEY = 'eprPackaging.homeUrl'

export function getCurrentRequestPath(request) {
  const path = request?.path ?? '/'
  const search = request?.url?.search ?? ''

  return `${path}${search}`
}

function getNavigationHistoryStateSafe(request, currentPath) {
  try {
    return getNavigationHistoryState(request, {
      excludePath: currentPath
    })
  } catch {
    // Session may be unavailable during error handling
  }

  return {
    previousUrl: null,
    currentInHistory: false
  }
}

function getRefererUrl(request) {
  const raw = request?.headers?.referer ?? request?.headers?.referrer

  if (!raw) {
    return null
  }

  try {
    return new URL(raw)
  } catch {
    return null
  }
}

function isSameHost(refererUrl, request) {
  return refererUrl.host === request?.info?.host
}

function isSafeInternalBackPath(pathWithQuery) {
  const [pathname] = pathWithQuery.split('?')

  return isSafeReturnPath(pathname)
}

function isAbsoluteUrl(path) {
  return (
    typeof path === 'string' &&
    (path.startsWith('http://') || path.startsWith('https://'))
  )
}

function removeForwardedPrefix(request, path) {
  const prefix = getForwardedPrefix(request)

  if (!prefix || (path !== prefix && !path.startsWith(`${prefix}/`))) {
    return path
  }

  return path.slice(prefix.length) || '/'
}

function isAllowedExternalBackUrl(candidateUrl) {
  const allowedUrls = [
    config.get(PACKAGING_HOME_URL_CONFIG_KEY),
    config.get('eprPackaging.manageYourRecyclingObligationsUrl'),
    config.get('eprPackaging.manageAccountUrl')
  ].filter(Boolean)

  return allowedUrls.some((base) => {
    try {
      const baseUrl = new URL(base)
      const normalizedBase = baseUrl.href.replace(/\/$/, '')

      return (
        candidateUrl.origin === baseUrl.origin &&
        candidateUrl.href.startsWith(normalizedBase)
      )
    } catch {
      return false
    }
  })
}

function resolveRefererBackLink(request, currentPath) {
  const referer = getRefererUrl(request)

  if (!referer) {
    return null
  }

  if (isSameHost(referer, request)) {
    const path = removeForwardedPrefix(
      request,
      `${referer.pathname}${referer.search}`
    )

    if (
      path !== currentPath &&
      isSafeInternalBackPath(path) &&
      !isBlockedNavigationPath(request, path)
    ) {
      return path
    }

    return null
  }

  if (isAllowedExternalBackUrl(referer)) {
    return referer.href
  }

  return null
}

function formatBackLinkHref(request, pathOrUrl) {
  if (isAbsoluteUrl(pathOrUrl)) {
    try {
      if (isAllowedExternalBackUrl(new URL(pathOrUrl))) {
        return pathOrUrl
      }
    } catch {
      return null
    }

    return null
  }

  if (isSafeInternalBackPath(pathOrUrl)) {
    return withForwardedPrefix(request, pathOrUrl)
  }

  return null
}

function resolveBackLinkTarget(
  request,
  { fallbackUrl = config.get(PACKAGING_HOME_URL_CONFIG_KEY) } = {}
) {
  const currentPath = getCurrentRequestPath(request)
  const { previousUrl, currentInHistory } = getNavigationHistoryStateSafe(
    request,
    currentPath
  )

  const historyBackLink = previousUrl
    ? formatBackLinkHref(request, previousUrl)
    : null

  if (historyBackLink) {
    return historyBackLink
  }

  // Once the current page is in the stack, trust the stack only. Falling back
  // to same-host Referer recreates an A↔B loop after the user clicks Back.
  if (!currentInHistory) {
    const refererBackLink = resolveRefererBackLink(request, currentPath)

    if (refererBackLink) {
      return formatBackLinkHref(request, refererBackLink) ?? refererBackLink
    }
  }

  return withForwardedPrefix(request, fallbackUrl)
}

/**
 * Where Back goes. A link back to the Packaging service carries the user's
 * language, so Packaging opens in the same one.
 */
export function resolveBackLinkHref(request, options) {
  const href = resolveBackLinkTarget(request, options)

  return isPackagingUrl(href)
    ? packagingLink(href, { locale: getLocale(request) })
    : href
}

/**
 * Account home, when this request came from the Packaging service. Browsers
 * send only the origin of another site as the referrer, so the exact Packaging
 * page is not known: account home is where Back goes. Null when the request
 * came from anywhere else, including this service's own pages under the
 * forwarded prefix.
 *
 * @param {object} request
 * @returns {string | null}
 */
export function resolvePackagingEntryBackLink(request) {
  const referer = getRefererUrl(request)
  const homeUrl = config.get(PACKAGING_HOME_URL_CONFIG_KEY)

  if (!referer) {
    return null
  }

  try {
    if (referer.origin !== new URL(homeUrl).origin) {
      return null
    }
  } catch {
    return null
  }

  // Behind a path prefix this service can share Packaging's host, and its own
  // pages then send a same-origin referrer under that prefix.
  const prefix = getForwardedPrefix(request)

  if (
    prefix &&
    (referer.pathname === prefix || referer.pathname.startsWith(`${prefix}/`))
  ) {
    return null
  }

  return packagingLink(homeUrl, { locale: getLocale(request) })
}

function isPackagingUrl(href) {
  if (!isAbsoluteUrl(href)) {
    return false
  }

  try {
    return isAllowedExternalBackUrl(new URL(href))
  } catch {
    return false
  }
}

export function shouldRecordNavigationHistory(request, response) {
  if (request.method !== 'get') {
    return false
  }

  if (response.statusCode >= statusCodes.badRequest) {
    return false
  }

  if (isPublicPath(request.path)) {
    return false
  }

  // A download leaves the browser on the page that started it, so Back must
  // not point at the download and fetch the file again.
  if (isFileDownload(response)) {
    return false
  }

  return isSafeInternalBackPath(getCurrentRequestPath(request))
}

function isFileDownload(response) {
  const headers = response?.headers ?? {}
  const disposition = Object.entries(headers).find(
    ([name]) => name.toLowerCase() === 'content-disposition'
  )?.[1]

  return (
    typeof disposition === 'string' &&
    disposition.trim().toLowerCase().startsWith('attachment')
  )
}

function isSuccessfulFormSubmitRedirect(request, response) {
  if (request.method !== 'post') {
    return false
  }

  const statusCode = response?.statusCode

  return (
    statusCode >= statusCodes.multipleChoices &&
    statusCode < statusCodes.badRequest
  )
}

export function recordNavigationHistory(request) {
  try {
    if (isSuccessfulFormSubmitRedirect(request, request.response)) {
      removeStoredNavigationPath(request, getCurrentRequestPath(request))

      return
    }

    if (!shouldRecordNavigationHistory(request, request.response)) {
      return
    }

    const currentPath = getCurrentRequestPath(request)

    setStoredNavigationPreviousUrl(request, currentPath, {
      entryReferer: resolveRefererBackLink(request, currentPath)
    })
  } catch {
    // Session may be unavailable during error handling
  }
}
