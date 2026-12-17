import Boom from '@hapi/boom'
import {
  parallelReadSignal,
  SupersededReadError
} from '#/server/common/helpers/parallel-read-context.js'

// Only use for independent, assigned data reads after all access checks.
// Hapi normally throws the fastest error. Keep the first read's usual failure
// behaviour and retain later errors in request.pre until we can check them in
// route order. A missing organisation must still win over a faster API error.
export function parallelReads(first, ...remaining) {
  const group = Symbol('parallelReads')
  const reads = [first, ...remaining]
  const prerequisites = reads.map((read, index) => ({
    ...read,
    ...(index > 0 && { failAction: 'ignore' }),
    async method(request, h) {
      const controllers = (request.app[group] ??= reads.map(
        () => new AbortController()
      ))
      try {
        return await parallelReadSignal.run(controllers[index].signal, () =>
          read.method(request, h)
        )
      } catch (error) {
        // Earlier reads can still determine the response. Later ones cannot.
        for (const controller of controllers.slice(index + 1)) {
          controller.abort(new SupersededReadError())
        }
        throw error
      }
    }
  }))

  return [
    prerequisites,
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
