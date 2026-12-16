import Boom from '@hapi/boom'

// Only use for independent, assigned data reads after all access checks.
// Hapi normally throws the fastest error. Keep the first read's usual failure
// behaviour and retain later errors in request.pre until we can check them in
// route order. A missing organisation must still win over a faster API error.
export function parallelReads(first, ...remaining) {
  return [
    [first, ...remaining.map((read) => ({ ...read, failAction: 'ignore' }))],
    function checkReadErrors(request, h) {
      for (const { assign } of remaining) {
        const result = request.pre[assign]
        if (Boom.isBoom(result)) {
          throw result
        }
      }
      return h.continue
    }
  ]
}
