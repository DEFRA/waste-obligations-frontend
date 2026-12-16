import Boom from '@hapi/boom'
import Hapi from '@hapi/hapi'
import { expect, test, vi } from 'vitest'
import { parallelReads } from './parallel-reads.js'

test('reports the first failing secondary read in route order even when it finishes last', async () => {
  const server = Hapi.server()
  const { promise, reject } = Promise.withResolvers()
  const lastRead = vi.fn(() => {
    throw Boom.badGateway()
  })
  const handler = vi.fn(() => 'unexpected')
  server.route({
    method: 'GET',
    path: '/',
    options: {
      pre: parallelReads(
        { assign: 'first', method: () => 'ok' },
        { assign: 'second', method: () => promise },
        { assign: 'third', method: lastRead }
      )
    },
    handler
  })

  try {
    const response = server.inject('/')
    try {
      await vi.waitFor(() => expect(lastRead).toHaveBeenCalledOnce())
    } finally {
      reject(Boom.notFound())
    }
    expect((await response).statusCode).toBe(404)
    expect(handler).not.toHaveBeenCalled()
  } finally {
    await server.stop()
  }
})
