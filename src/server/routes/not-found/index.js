import Boom from '@hapi/boom'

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
        handler() {
          throw Boom.notFound()
        }
      })
    }
  }
}
