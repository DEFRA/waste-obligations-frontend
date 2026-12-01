import { config } from '../../config.js'
import { paths } from '../../paths.js'
import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'
import { appendLangQuery } from '#/server/common/helpers/i18n/locale-url.js'
import { translate } from '#/server/common/helpers/i18n/translate.js'
import { packagingLink } from '#/server/common/helpers/packaging-link.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'

function isAuthenticated(request) {
  try {
    return Boolean(request?.yar?.get('credentials'))
  } catch {
    // Session may be unavailable during error handling
    return false
  }
}

export function buildNavigation(request) {
  const locale = getLocale(request)

  if (!isAuthenticated(request)) {
    return [
      {
        text: translate(locale, 'common.nav.signIn'),
        href: withForwardedPrefix(
          request,
          appendLangQuery(paths.signInOidc, locale)
        )
      }
    ]
  }

  return [
    {
      text: translate(locale, 'common.nav.home'),
      href: packagingLink(config.get('eprPackaging.homeUrl'), { locale })
    },
    {
      text: translate(locale, 'common.nav.manageAccount'),
      href: packagingLink(config.get('eprPackaging.manageAccountUrl'), {
        locale
      })
    },
    {
      text: translate(locale, 'common.nav.signOut'),
      href: withForwardedPrefix(request, appendLangQuery(paths.signOut, locale))
    }
  ]
}
