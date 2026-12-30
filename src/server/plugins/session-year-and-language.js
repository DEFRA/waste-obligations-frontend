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

/**
 * Keeps a supported language from the address in the session. A language that
 * is not supported is ignored: the one already in use stays, and the value is
 * taken out of the address all the same.
 *
 * @returns {boolean} whether `lang` is to be taken out of the address
 */
function keepLanguage(request) {
  if (!('lang' in request.query)) {
    return false
  }

  const language = normaliseLocale(request.query.lang)

  if (isSupportedLocale(language)) {
    request.yar.set(USER_LOCALE_SESSION_KEY, language)
  }

  return true
}

/**
 * Keeps a year the user can choose from the address in the session. A year
 * they cannot choose is ignored while a year is in use, so that year stays.
 * With none in use, the route decides what it leads to: the current year, the
 * compliance record page or an error.
 *
 * @returns {boolean} whether `year` is to be taken out of the address
 */
function keepYear(request) {
  if (!('year' in request.query)) {
    return false
  }

  const year = choosableYear(request.query.year)

  if (year === null) {
    return readSessionYear(request) !== null
  }

  request.yar.set(SESSION_YEAR_KEY, year)

  return true
}

function onReadRequest(request, h) {
  // The address is sent back as a redirect, so a path that a browser could
  // read as another website's address ("//example.org" or "/\example.org") is
  // left alone for the route to answer, and nothing is kept from it.
  if (!isSafeReturnPath(request.path)) {
    return h.continue
  }

  const removed = new Set()

  if (keepLanguage(request)) {
    removed.add('lang')
  }

  if (keepYear(request)) {
    removed.add('year')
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
  // A form's fields arrive as an object; any other body (plain text, for
  // example) carries no year.
  const form =
    request.payload !== null && typeof request.payload === 'object'
      ? request.payload
      : {}
  const formYear = choosableYear(form.year)

  // The year the page showed is part of the form, so an action applies to
  // that year even when another tab has since chosen a different one.
  if ('year' in form) {
    delete form.year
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
