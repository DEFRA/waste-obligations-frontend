import Boom from '@hapi/boom'

import { getLocale } from '#/server/common/helpers/i18n/get-locale.js'

/**
 * Answers every page address no other route matches. Hapi's built-in not-found
 * route skips cookie parsing and the pre-auth extensions, so the session is
 * never loaded and the page looks signed out and in the default language.
 */
export const notFound = {
  plugin: {
    name: 'not-found',
    register(server) {
      server.route({
        method: 'GET',
        path: '/{any*}',
        // A missing page is a 404, not a reason to sign in.
        options: { plugins: { requireAuth: false } },
        handler(request) {
          // Saves a language chosen on this page. The error page reads it only
          // after the session has been written, which is too late to keep it.
          getLocale(request)
          throw Boom.notFound()
        }
      })
    }
  }
}
