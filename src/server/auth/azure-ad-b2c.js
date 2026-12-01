/**
 * Azure AD B2C OpenID Connect helpers (authority URL and end-session / logout).
 */

import { validateAuthenticationHost } from './authentication-host.js'

import { paths } from '#/config/paths.js'
import { config } from '#/config/config.js'
import { logApplicationError } from '#/server/common/helpers/logging/application-error.js'
import { withForwardedPrefix } from '#/server/common/helpers/proxy/forwarded-prefix.js'

export function decodeIdTokenProfile(idToken) {
  if (!idToken) {
    return {}
  }

  try {
    const payload = idToken.split('.')[1]

    if (!payload) {
      return {}
    }

    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    return {}
  }
}

export const AZURE_AD_B2C_AUTH_STRATEGY = 'azure-ad-b2c'

export function getBellAzureAdB2cCookieName() {
  return config.get('auth.azureAdB2c.cookieName')
}

export function getB2cAuthorityPrefix(cfg) {
  if (!cfg) {
    return null
  }
  if (cfg.instance && cfg.domain && cfg.userFlow) {
    const inst = String(cfg.instance).replace(/\/$/, '')
    return `${inst}/${cfg.domain}/${cfg.userFlow}`
  }
  if (cfg.tenantName && cfg.userFlow) {
    return `https://${cfg.tenantName}.b2clogin.com/${cfg.tenantName}.onmicrosoft.com/${cfg.userFlow}`
  }
  return null
}

export function buildB2cLogoutUrl(
  authorityPrefix,
  postLogoutRedirectAbsoluteUrl
) {
  const base = `${authorityPrefix}/oauth2/v2.0/logout`
  if (!postLogoutRedirectAbsoluteUrl) {
    return base
  }
  const params = new URLSearchParams({
    post_logout_redirect_uri: postLogoutRedirectAbsoluteUrl
  })
  return `${base}?${params.toString()}`
}

function firstForwarded(value) {
  if (!value || typeof value !== 'string') {
    return undefined
  }
  return value.split(',')[0].trim()
}

function requestProtocol(request) {
  const forwardedProto = firstForwarded(request.headers['x-forwarded-proto'])

  if (forwardedProto === 'https' || forwardedProto === 'http') {
    return forwardedProto
  }

  return request.server.info.protocol === 'https' ? 'https' : 'http'
}

function authenticationOrigin(request) {
  const authority = Object.hasOwn(request.headers, 'x-forwarded-host')
    ? request.headers['x-forwarded-host']
    : request.headers.host || request.info.host
  const host = validateAuthenticationHost(
    authority,
    config.get('auth.azureAdB2c.allowedHosts')
  )
  return `${requestProtocol(request)}://${host}`
}

function isRequestHttps(request) {
  return requestProtocol(request) === 'https'
}

function toHttpsIfNeeded(url, request) {
  if (isRequestHttps(request) && url.protocol === 'http:') {
    url.protocol = 'https:'
  }
  return url
}

function resolveAbsolutePostLogoutUrl(raw, request) {
  const url = toHttpsIfNeeded(new URL(raw), request)
  return url.href
}

/**
 * The absolute URL the browser uses for a path on this service: the validated
 * public host and protocol, and any reverse-proxy prefix. Throws for a host
 * outside `auth.azureAdB2c.allowedHosts`.
 */
export function absoluteServiceUrl(request, path) {
  return `${authenticationOrigin(request)}${withForwardedPrefix(request, path)}`
}

function resolveRelativePostLogoutUrl(path, request) {
  return absoluteServiceUrl(request, path)
}

function resolvePostLogoutPathInput(pathOrUrl) {
  return (pathOrUrl || paths.signedOut).trim() || paths.signedOut
}

function normalizePostLogoutPath(pathOrUrl) {
  const raw = resolvePostLogoutPathInput(pathOrUrl)
  return raw.startsWith('/') ? raw : `/${raw}`
}

export function resolvePostLogoutAbsoluteUri(request, pathOrUrl) {
  const raw = resolvePostLogoutPathInput(pathOrUrl)
  if (/^https?:\/\//i.test(raw)) {
    return resolveAbsolutePostLogoutUrl(raw, request)
  }

  const path = normalizePostLogoutPath(raw)
  return resolveRelativePostLogoutUrl(path, request)
}

export function logAzureAdB2cAuthFailure(request, err) {
  logApplicationError(
    request.logger,
    'warn',
    err,
    'Azure AD B2C authentication failed'
  )
}

export function bellRedirectLocation(request) {
  const callbackPath = request.path || paths.signInOidc
  return `${authenticationOrigin(request)}${withForwardedPrefix(request, callbackPath)}`
}

export function buildB2cOAuthEndpoint(cfg, suffix) {
  if (cfg.instance && cfg.domain) {
    return `${cfg.instance}/${cfg.domain}/${cfg.userFlow}/${suffix}`
  }
  return `https://${cfg.tenantName}.b2clogin.com/${cfg.tenantName}.onmicrosoft.com/${cfg.userFlow}/${suffix}`
}
