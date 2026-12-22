import {
  isSupportedLocale,
  normaliseLocale
} from '#/server/common/helpers/i18n/locales.js'

/**
 * A link to the Packaging (Azure) service: it carries the user's language, Welsh
 * or English, and, when given, the obligation year.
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
  // Packaging keeps the last language it was given for the rest of the visit, so
  // English is sent as well as Welsh. A language already on the link is replaced.
  // For a language Packaging does not offer, none is sent.
  if (isSupportedLocale(locale)) {
    parsed.searchParams.set('lang', normaliseLocale(locale))
  } else {
    parsed.searchParams.delete('lang')
  }

  return parsed.href
}
