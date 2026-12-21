import { organisationForMissingDeclaration } from '#/server/routes/_shared/obligations/_middlewares/organisation-for-missing-declaration.js'
import { config } from '#/config/config.js'
import {
  startAuthenticatedTestServer,
  stopTestServer
} from '#/test-helpers/auth-helper.js'

// Classify by Hapi assignment, or by function name for unassigned guards.
// A dependent read needs a documented dependency and its own ordering test.
const independentReads = new Set([
  'organisation',
  'obligations',
  'declarations',
  'complianceDeclaration',
  'awaitingAcceptancePrns',
  'prns',
  'prn',
  'cachedPayload'
])
const guards = new Set([
  'currentOrganisation',
  'currentComplianceScheme',
  'approvedUser',
  'canActOnNotes',
  'healthAllAccess',
  'validatePreviousYear',
  'validateObligationsYear',
  'redirectLockedDeclaration',
  'redirectLockedMaterial'
])

function checkPrerequisites(pre) {
  let reads
  for (const [index, entry] of pre.entries()) {
    const group = Array.isArray(entry) ? entry : [entry]
    // The previous-year page only needs the regulator lookup when no
    // submitted declaration or scheme nation already answers the question.
    if (
      group.some(
        (item) => item.method === organisationForMissingDeclaration.method
      )
    ) {
      if (group.length !== 1 || !reads?.includes('declarations')) {
        throw new Error(
          'Run the conditional organisation lookup after declarations'
        )
      }
      continue
    }
    const names = group.map((item) => item.assign ?? (item.method ?? item).name)
    if (names.every((name) => independentReads.has(name))) {
      if (reads) {
        throw new Error(
          `Group independent reads with parallelReads: ${[...reads, ...names].join(', ')}`
        )
      }
      if (group.length > 1 && pre[index + 1]?.name !== 'checkReadErrors') {
        throw new Error('Use parallelReads to preserve error order')
      }
      reads = names
      continue
    }
    const guard = names.find((name) => guards.has(name))
    if (guard) {
      if (group.length > 1 || reads) {
        throw new Error(`Run ${guard} before page reads`)
      }
      continue
    }
    if (group.length !== 1 || names[0] !== 'checkReadErrors' || !reads) {
      throw new Error(
        `Classify prerequisite ${names.join(', ')} as a guard, independent read or documented dependency`
      )
    }
  }
}

test('all registered routes group independent reads after access and redirect checks', async () => {
  const flags = ['features.showPrns', 'features.manageObligations']
  const previous = flags.map((key) => config.get(key))
  let server
  try {
    for (const key of flags) config.set(key, true)
    const started = await startAuthenticatedTestServer()
    server = started.server
    const routes = server.table().filter((route) => route.settings.pre?.length)
    expect(routes.length).toBeGreaterThan(0)
    for (const { method, path, settings } of routes) {
      expect(
        () => checkPrerequisites(settings.pre),
        `${method.toUpperCase()} ${path}`
      ).not.toThrow()
    }
  } finally {
    flags.forEach((key, i) => config.set(key, previous[i]))
    if (server) await stopTestServer(server)
  }
})

test.each([
  [
    [{ assign: 'organisation' }, { assign: 'prns' }],
    /parallelReads: organisation, prns/
  ],
  [
    [[{ assign: 'approvedUser' }, { assign: 'organisation' }]],
    /Run approvedUser before/
  ],
  [
    [[{ assign: 'declarations' }, { assign: 'cachedPayload' }]],
    /Use parallelReads/
  ],
  [[organisationForMissingDeclaration], /after declarations/],
  [
    [[{ assign: 'declarations' }, organisationForMissingDeclaration]],
    /after declarations/
  ],
  [
    [{ assign: 'declarations' }, { assign: 'organisation' }],
    /Group independent reads/
  ],
  [[{ assign: 'newRead' }], /Classify prerequisite newRead/]
])('rejects an unsafe or unclassified prerequisite list %j', (pre, message) => {
  expect(() => checkPrerequisites(pre)).toThrow(message)
})
