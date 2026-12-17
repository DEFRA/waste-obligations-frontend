import Boom from '@hapi/boom'
import Hapi from '@hapi/hapi'
import { expect, test, vi } from 'vitest'
import { BaseApiService } from '#/server/services/base/base-api.service.js'
import {
  parallelReadSignal,
  SupersededReadError
} from '#/server/common/helpers/parallel-read-context.js'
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

test('a missing organisation cancels an in-flight read and a pending retry without changing the 404', async () => {
  const server = Hapi.server()
  const first = Promise.withResolvers()
  const discarded = Promise.withResolvers()
  const fetchImpl = vi.fn().mockResolvedValue({
    status: 500,
    body: { cancel: discarded.resolve }
  })
  const api = new BaseApiService({
    baseUrl: 'http://localhost',
    serviceName: 'test-api',
    authMode: 'none',
    fetchImpl
  })
  const cancelled = vi.fn()
  const started = Promise.withResolvers()
  server.route({
    method: 'GET',
    path: '/',
    options: {
      pre: parallelReads(
        { assign: 'organisation', method: () => first.promise },
        {
          assign: 'obligations',
          method: () =>
            api.getJson('/obligations').catch((error) => {
              cancelled(error)
              throw error
            })
        },
        {
          assign: 'prns',
          method: () =>
            new Promise((resolve, reject) => {
              const signal = parallelReadSignal.getStore()
              signal.addEventListener(
                'abort',
                () => {
                  cancelled(signal.reason)
                  reject(signal.reason)
                },
                { once: true }
              )
              started.resolve()
            })
        }
      )
    },
    handler: () => 'unexpected'
  })
  try {
    const response = server.inject('/')
    await Promise.all([discarded.promise, started.promise])
    await new Promise((resolve) => setImmediate(resolve))
    first.reject(Boom.notFound())
    expect((await response).statusCode).toBe(404)
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(2))
    expect(cancelled).toHaveBeenCalledWith(expect.any(SupersededReadError))
    expect(fetchImpl).toHaveBeenCalledOnce()
  } finally {
    await server.stop()
  }
})

test('a secondary failure cancels only later reads in the same request', async () => {
  const [group] = parallelReads(
    { assign: 'first', method: () => parallelReadSignal.getStore() },
    {
      assign: 'second',
      method: () => {
        throw Boom.badGateway()
      }
    },
    { assign: 'third', method: () => parallelReadSignal.getStore() }
  )
  const request = { app: {} }
  const first = await group[0].method(request)
  const third = await group[2].method(request)
  const other = await group[2].method({ app: {} })
  await expect(group[1].method(request)).rejects.toThrow()
  expect(first.aborted).toBe(false)
  expect(third.aborted).toBe(true)
  expect(other.aborted).toBe(false)
  expect(parallelReadSignal.getStore()).toBeUndefined()
})
