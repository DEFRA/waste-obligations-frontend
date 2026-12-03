import Hapi from '@hapi/hapi'
import hapiPino from 'hapi-pino'
import { ecsFormat } from '@elastic/ecs-pino-format'
import { describe, expect, test } from 'vitest'
import { requestRouteReference } from './request-route-reference.js'
import { loggerOptions } from './logger-options.js'

describe('request route reference', () => {
  test('adds the matched template to the existing response log without path values', async () => {
    const lines = []
    const server = Hapi.server()
    await server.register({
      plugin: hapiPino,
      options: {
        ...ecsFormat(),
        redact: loggerOptions.redact,
        stream: { write: (line) => lines.push(JSON.parse(line)) }
      }
    })
    await server.register(requestRouteReference)
    server.route({
      method: 'GET',
      path: '/producer/{organisationId}/example',
      handler: () => 'ok'
    })

    await server.inject({
      url: '/producer/private-id/example?query=private-value',
      headers: { referer: 'https://example.org/?secret=private-referrer' }
    })
    const responseLog = lines.find((line) => line.responseTime !== undefined)
    expect(responseLog.event.reference).toBe(
      '/producer/{organisationId}/example'
    )
    expect(responseLog.event.reference).not.toContain('private')
    expect(JSON.stringify(responseLog)).not.toContain('private-value')
    expect(JSON.stringify(responseLog)).not.toContain('private-referrer')
    await server.stop()
  })

  test('does not fail when request logging is disabled or ignored', async () => {
    const server = Hapi.server()
    await server.register(requestRouteReference)
    server.route({ method: 'GET', path: '/example', handler: () => 'ok' })
    expect((await server.inject('/example')).statusCode).toBe(200)
    await server.stop()
  })
})
