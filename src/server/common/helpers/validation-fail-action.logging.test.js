import Hapi from '@hapi/hapi'
import hapiPino from 'hapi-pino'
import { ecsFormat } from '@elastic/ecs-pino-format'
import { describe, expect, test } from 'vitest'

import { producerComplianceRouteOptions } from '#/server/routes/_shared/compliance/compliance-route-options.js'
import { loggerOptions } from '#/server/plugins/logger-options.js'
import { requestTracing } from '#/server/plugins/request-tracing.js'

const organisationId = '00000000-0000-4000-8000-000000000001'

describe('validation failure log record', () => {
  test('identifies the failed rule and the request trace without submitted values', async () => {
    const lines = []
    const server = Hapi.server()
    await server.register(requestTracing)
    await server.register({
      plugin: hapiPino,
      options: {
        ...ecsFormat(),
        mixin: loggerOptions.mixin,
        redact: loggerOptions.redact,
        level: 'info',
        stream: { write: (line) => lines.push(JSON.parse(line)) }
      }
    })
    server.decorate('toolkit', 'view', function () {
      return this.response('Bad Request')
    })
    server.route({
      method: 'GET',
      path: '/producer/{organisationId}/example',
      options: producerComplianceRouteOptions,
      handler: () => 'ok'
    })

    const response = await server.inject({
      url: `/producer/${organisationId}/example?year=9999&note=private-value`,
      headers: { 'x-cdp-request-id': 'trace-123' }
    })

    expect(response.statusCode).toBe(400)
    const failures = lines.filter(
      (line) => line.message === 'Request validation failed'
    )
    expect(failures).toHaveLength(1)
    expect(failures[0]).toMatchObject({
      'log.level': 'warn',
      trace: { id: 'trace-123' },
      event: {
        action: 'request_validation_failed',
        outcome: 'failure',
        reason: 'query.year is above the maximum allowed',
        reference: '/producer/{organisationId}/example'
      },
      error: { code: 'number.max' },
      http: { response: { status_code: 400 } }
    })
    expect(JSON.stringify(failures[0])).not.toContain('private-value')
    expect(JSON.stringify(failures[0])).not.toContain('9999')

    await server.stop()
  })
})
