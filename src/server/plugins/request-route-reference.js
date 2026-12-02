// Add the registered route pattern after routing, before hapi-pino logs the response.
// CDP retains event.reference; it currently filters out http.route.
export const requestRouteReference = {
  plugin: {
    name: 'request-route-reference',
    register(server) {
      server.ext('onPreResponse', (request, h) => {
        if (request.route.path && request.logger?.setBindings) {
          request.logger.setBindings({
            event: { reference: request.route.path }
          })
        }
        return h.continue
      })
    }
  }
}
