// The service keeps the year and language in the session and takes them out of
// the address, so the address a user lands on has neither.
const SESSION_QUERY_KEYS = ['year', 'lang']

/**
 * The address a user ends up on after opening `path`: the same path and query
 * without the year and language.
 *
 * @param {string} path  A path (or URL) that may carry `year` and `lang`.
 * @returns {string}
 */
export function addressOf(path) {
  const [pathname, query = ''] = path.split('?')
  const params = new URLSearchParams(query)

  SESSION_QUERY_KEYS.forEach((key) => params.delete(key))

  return params.size ? `${pathname}?${params}` : pathname
}
