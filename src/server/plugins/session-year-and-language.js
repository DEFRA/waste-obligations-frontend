import { isSafeReturnPath } from '#/config/paths.js'
import { now } from '#/server/common/helpers/clock.js'
import { USER_LOCALE_SESSION_KEY } from '#/server/common/helpers/i18n/get-locale.js'
import {
  isSupportedLocale,
  normaliseLocale
} from '#/server/common/helpers/i18n/locales.js'
import { getSelectableYears } from '#/server/routes/_shared/obligations/selectable-years.js'

/** Session key for the year the user is working in. */
export const SESSION_YEAR_KEY = 'obligationYear'

const READ_METHODS = new Set(['get', 'head'])
const YEAR_PATTERN = /^\d{4}$/

function readSessionYear(request) {
  const year = request.yar?.get(SESSION_YEAR_KEY)

  return Number.isInteger(year) ? year : null
}

/**
 * The year when it is a year the user can choose, otherwise null.
 *
 * @param {unknown} value
 * @returns {number | null}
 */
function choosableYear(value) {
  if (typeof value !== 'string' || !YEAR_PATTERN.test(value)) {
    return null
  }

  const year = Number(value)

  return getSelectableYears(now()).includes(year) ? year : null
}

function routeTakesYear(request) {
  const schema = request.route.settings.validate?.query

  return Boolean(schema?.describe?.().keys?.year)
}

function addressWithout(request, removed) {
  const params = new URLSearchParams()

  for (const [key, value] of new URLSearchParams(request.url.search)) {
    if (!removed.has(key)) {
      params.append(key, value)
    }
  }

  const search = params.toString()

  return search ? `${request.path}?${search}` : request.path
}

/**
 * Gives the request the year it is for, first among its query values and in
 * its address, as when the address carried it, so the links and back links
 * built from the request keep the year.
 */
function giveRequestYear(request, year) {
  const others = Object.entries(request.query)

  for (const [key] of others) {
    delete request.query[key]
  }

  request.query.year = String(year)

  for (const [key, value] of others) {
    request.query[key] = value
  }

  const params = new URLSearchParams({ year: String(year) })

  for (const [key, value] of request.url.searchParams) {
    params.append(key, value)
  }

  request.url.search = params.toString()
}

function onReadRequest(request, h) {
  // The address is sent back as a redirect, so a path that a browser could
  // read as another website's address ("//example.org" or "/\example.org") is
  // left alone for the route to answer, and nothing is kept from it.
  if (!isSafeReturnPath(request.path)) {
    return h.continue
  }

  const removed = new Set()

  // A language that is not supported is ignored: the one already in use stays,
  // and the value is taken out of the address all the same.
  if ('lang' in request.query) {
    const language = normaliseLocale(request.query.lang)

    if (isSupportedLocale(language)) {
      request.yar.set(USER_LOCALE_SESSION_KEY, language)
    }

    removed.add('lang')
  }

  if ('year' in request.query) {
    const year = choosableYear(request.query.year)

    if (year !== null) {
      request.yar.set(SESSION_YEAR_KEY, year)
      removed.add('year')
    } else if (readSessionYear(request) !== null) {
      // The year in use stays. With none in use, the route decides what a year
      // the user cannot choose leads to: the current year, the compliance
      // record page or an error.
      removed.add('year')
    }
  }

  if (removed.size > 0) {
    return h.redirect(addressWithout(request, removed)).takeover()
  }

  const sessionYear = readSessionYear(request)

  if (
    !('year' in request.query) &&
    sessionYear !== null &&
    routeTakesYear(request)
  ) {
    giveRequestYear(request, sessionYear)
  }

  return h.continue
}

function onWriteRequest(request, h) {
  const sessionYear = readSessionYear(request)
  const formYear = choosableYear(request.payload?.year)

  // The year the page showed is part of the form, so an action applies to
  // that year even when another tab has since chosen a different one.
  if (request.payload && 'year' in request.payload) {
    delete request.payload.year
  }

  const year = formYear ?? sessionYear

  if (!('year' in request.query) && year !== null && routeTakesYear(request)) {
    giveRequestYear(request, year)
  }

  return h.continue
}

/**
 * Keeps the year and language the user arrives with (from Packaging, or from
 * a link or form on this service) in the session and takes them out of the
 * address. Pages and actions read the year from the session unless the form
 * they were submitted from carries its own.
 */
export const sessionYearAndLanguage = {
  plugin: {
    name: 'session-year-and-language',
    register(server) {
      server.ext('onPostAuth', (request, h) => {
        if (!request.yar) {
          return h.continue
        }

        return READ_METHODS.has(request.method)
          ? onReadRequest(request, h)
          : onWriteRequest(request, h)
      })
    }
  }
}
