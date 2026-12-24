import { normaliseLocale } from '#/server/common/helpers/i18n/locales.js'

const WELSH = 'cy'
const WELSH_SUFFIX = `.${WELSH}`

/**
 * A link to a GOV.UK page: GOV.UK publishes the Welsh translation of a page at
 * the same address ending ".cy".
 *
 * @param {string | undefined} url  The absolute address of the English page.
 * @param {object} options
 * @param {string} options.locale  The user's language on this service.
 * @returns {string | undefined}  Unchanged for English, or when it is missing or
 * not absolute.
 */
export function govUkLink(url, { locale }) {
  if (normaliseLocale(locale) !== WELSH || !URL.canParse(url)) {
    return url
  }

  const parsed = new URL(url)
  const path = parsed.pathname.replace(/\/$/, '')
  if (!path.endsWith(WELSH_SUFFIX)) {
    parsed.pathname = `${path}${WELSH_SUFFIX}`
  }

  return parsed.href
}
