import {
  DEFAULT_LOCALE,
  isSupportedLocale,
  normaliseLocale
} from '#/server/common/helpers/i18n/locales.js'

/**
 * A link to the Packaging (Azure) service that keeps both services in step:
 * it always says which language to show (Packaging otherwise keeps the last
 * one chosen there) and, when given, the obligation year.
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
  parsed.searchParams.set(
    'lang',
    isSupportedLocale(locale) ? normaliseLocale(locale) : DEFAULT_LOCALE
  )

  return parsed.href
}
