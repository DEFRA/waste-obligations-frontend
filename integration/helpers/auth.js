import { expect } from '@playwright/test'

async function assertSignInSucceeded(page) {
  const signInFailedHeading = page.getByRole('heading', {
    name: 'Sign in failed',
    level: 1
  })

  try {
    await expect(signInFailedHeading).not.toBeVisible({ timeout: 10_000 })
  } catch {
    throw new Error(
      'Mock sign-in failed. Ensure the integration server entry point is used, WireMock is running, and backend-account stubs are loaded.'
    )
  }
}

function parseExpectedPath(path) {
  const [expectedPathname, expectedQuery = ''] = path.split('?')
  return { expectedPathname, expectedQuery }
}

// The service keeps the year and language in the session and takes them out of
// the address, so a page opened with them lands on the address without them.
const SESSION_QUERY_KEYS = ['year', 'lang']

function matchesExpectedPath(
  url,
  expectedPathname,
  expectedQuery,
  { keepsAddress = false } = {}
) {
  if (
    url.pathname !== expectedPathname &&
    !url.pathname.endsWith(expectedPathname)
  ) {
    return false
  }

  const remaining = new URLSearchParams(expectedQuery)
  SESSION_QUERY_KEYS.forEach((key) => remaining.delete(key))

  // The year and language are taken out of the address. The one case that
  // keeps them is a year the user cannot choose when no year is in use yet,
  // which the route answers itself. A journey says it expects that with
  // `keepsAddress`.
  return (
    url.search === (remaining.size ? `?${remaining}` : '') ||
    (keepsAddress && expectedQuery !== '' && url.search === `?${expectedQuery}`)
  )
}

export async function visitAuthenticatedPath(
  page,
  path,
  { expectExactPath = true, keepsAddress = false } = {}
) {
  const { expectedPathname, expectedQuery } = parseExpectedPath(path)

  await page.goto(path.replace(/^\//, ''))

  if (page.url().includes('/signin-oidc')) {
    await page.waitForURL((url) =>
      matchesExpectedPath(url, expectedPathname, expectedQuery, {
        keepsAddress
      })
    )
  }

  await assertSignInSucceeded(page)

  if (!expectExactPath) {
    return
  }

  const currentUrl = new URL(page.url())
  if (
    !matchesExpectedPath(currentUrl, expectedPathname, expectedQuery, {
      keepsAddress
    })
  ) {
    throw new Error(
      `Expected to land on ${path} but got ${page.url()}. Check the integration server entry point and stack.`
    )
  }
}
