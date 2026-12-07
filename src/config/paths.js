/* v8 ignore start */
export const paths = {
  cookies: '/cookies',
  signInOidc: '/signin-oidc',
  signOut: '/sign-out',
  clearSession: '/clear-session',
  signedOut: '/signed-out',
  health: '/health',
  healthAll: '/health/all'
}
/* v8 ignore stop */

/**
 * @param {string} returnPath
 * @returns {boolean}
 */
export function isSafeReturnPath(returnPath) {
  if (!returnPath || typeof returnPath !== 'string') {
    return false
  }

  // A browser reads "/\" as "//", the start of another website's address.
  if (!returnPath.startsWith('/') || /^\/[/\\]/.test(returnPath)) {
    return false
  }

  return !returnPath.includes('://')
}
