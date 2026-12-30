const SESSION_QUERY_KEYS = ['year', 'lang']

// The address a browser is sent to when the service takes `year` and `lang` out
// of it (they are kept in the session), or null when this is not that redirect.
// The redirect location may carry the reverse-proxy prefix; the address
// returned is the one the service itself is asked for.
function cleanupAddress(options, response) {
  const location = response.headers.location

  if (
    (options.method && options.method.toUpperCase() !== 'GET') ||
    response.statusCode !== 302 ||
    typeof location !== 'string' ||
    typeof options.url !== 'string'
  ) {
    return null
  }

  const requested = new URL(options.url, 'http://test.local')

  if (!SESSION_QUERY_KEYS.some((key) => requested.searchParams.has(key))) {
    return null
  }

  const remaining = new URLSearchParams(requested.searchParams)
  SESSION_QUERY_KEYS.forEach((key) => remaining.delete(key))
  const address = `${requested.pathname}${remaining.size ? `?${remaining}` : ''}`

  return location.endsWith(address) ? address : null
}

function setCookieEntries(response) {
  return [response.headers['set-cookie'] ?? []].flat()
}

function cookieNameOf(entry) {
  return entry.split('=')[0]
}

/**
 * Makes `server.inject` behave like a browser for the one redirect the service
 * makes when a request carries `year` or `lang` (it keeps both in the session
 * and sends the browser on to the same address without them): the redirect is
 * followed, with the session cookie it set, and the caller gets the page's
 * response and every cookie the browser would now hold.
 *
 * @param {import('@hapi/hapi').Server} server
 */
export function followSessionQueryCleanup(server) {
  const inject = server.inject.bind(server)

  server.inject = async (options) => {
    const response = await inject(options)
    const address = cleanupAddress(options, response)

    if (!address) {
      return response
    }

    const fresh = setCookieEntries(response).map((entry) => entry.split(';')[0])
    const freshNames = new Set(fresh.map(cookieNameOf))
    const kept = (options.headers?.cookie ?? '')
      .split('; ')
      .filter(Boolean)
      .filter((part) => !freshNames.has(cookieNameOf(part)))
    const cookie = [...fresh, ...kept].join('; ')

    const followed = await inject({
      ...options,
      url: address,
      headers: { ...options.headers, ...(cookie && { cookie }) }
    })

    // The later response's value wins for a cookie both set.
    const byName = new Map()

    for (const entry of [
      ...setCookieEntries(response),
      ...setCookieEntries(followed)
    ]) {
      byName.set(cookieNameOf(entry), entry)
    }

    if (byName.size > 0) {
      followed.headers['set-cookie'] = [...byName.values()]
    }

    return followed
  }

  return server
}
