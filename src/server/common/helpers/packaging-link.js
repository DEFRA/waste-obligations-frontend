import {
  isSupportedLocale,
  normaliseLocale
} from '#/server/common/helpers/i18n/locales.js'

const WELSH = 'cy'

/**
 * A link to the Packaging (Azure) service: Welsh users' links ask for Welsh,
 * and, when given, it carries the obligation year.
 *
 * @param {string | undefined} url  An absolute Packaging URL.
 * @param {object} options
 * @param {string} options.locale  The user's language on this service.
 * @param {number | string} [options.year]
 * @returns {string | undefined}  Unchanged when it is missing or not absolute.
 */
export function packagingLink(url, { locale, year } = {}) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return url
  }

  if (year) {
    parsed.searchParams.set('year', String(year))
  }
  // English is the default, so only Welsh is sent. A language already on the
  // link (from an earlier Welsh page) is dropped for an English user.
  if (isSupportedLocale(locale) && normaliseLocale(locale) === WELSH) {
    parsed.searchParams.set('lang', WELSH)
  } else {
    parsed.searchParams.delete('lang')
  }

  return parsed.href
}
