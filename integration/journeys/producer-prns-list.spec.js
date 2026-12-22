import { expect, test } from '../fixtures/test.js'

import {
  PRODUCER_DECEMBER_WASTE_PRN_ID,
  INTEGRATION_OBLIGATION_YEAR,
  PRODUCER_AWAITING_ACCEPTANCE_PRN_ID,
  PRODUCER_ORGANISATION_ID,
  producerObligationsPath,
  producerPrnPath,
  producerPrnsPath
} from '../fixtures/producer-scenario.js'
import { visitAuthenticatedPath } from '../helpers/auth.js'
import { spokenNumber } from '../helpers/spoken-number.js'

test.describe('Producer PRNs list', () => {
  test('opens from manage obligations, lists awaiting-acceptance notes, and links to the PRN', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const obligationsUrl = `${producerObligationsPath()}?year=${year}`
    const listUrl = `${producerPrnsPath()}?year=${year}`
    const prnUrl = `${producerPrnPath(PRODUCER_AWAITING_ACCEPTANCE_PRN_ID)}?year=${year}`
    const checkSelectionUrl = `${producerPrnsPath()}/check-selection?year=${year}`

    await visitAuthenticatedPath(page, obligationsUrl)

    await page
      .getByRole('link', {
        name: 'Accept or reject PRNs and PERNs',
        exact: true
      })
      .click()

    await expect(page).toHaveURL(new RegExp(`${listUrl.replace('?', '\\?')}$`))
    await expect(page).toHaveTitle(/Accept or reject PRNs and PERNs/)
    await expect(
      page.getByRole('heading', {
        name: `Accept or reject PRNs and PERNs for ${year}`,
        exact: true,
        level: 1
      })
    ).toBeVisible()
    await expect(
      page.getByText(
        "Select the PRNs or PERNs you want to accept. You can also review each one by opening it and selecting 'accept' or 'reject'."
      )
    ).toBeVisible()

    await expect(
      page.getByRole('columnheader', { name: 'PRN or PERN number' })
    ).toBeVisible()
    await expect(
      page.getByRole('columnheader', { name: 'Material' })
    ).toBeVisible()
    await expect(
      page.getByRole('columnheader', { name: 'Date issued' })
    ).toBeVisible()
    await expect(
      page.getByRole('columnheader', { name: 'December waste' })
    ).toBeVisible()
    await expect(
      page.getByRole('columnheader', { name: 'Issued by' })
    ).toBeVisible()
    await expect(
      page.getByRole('columnheader', { name: 'Tonnage' })
    ).toBeVisible()
    await expect(
      page.getByRole('columnheader', { name: 'Issuer note' })
    ).toBeVisible()

    await expect(page.getByRole('checkbox')).toHaveCount(3)
    await expect(
      page.getByRole('link', { name: spokenNumber('PRN001') })
    ).toHaveAttribute(
      'href',
      new RegExp(
        `/producer/${PRODUCER_ORGANISATION_ID}/prns/${PRODUCER_AWAITING_ACCEPTANCE_PRN_ID}\\?year=${year}$`
      )
    )
    await expect(page.getByText('Reprocessor Ltd').first()).toBeVisible()
    await expect(page.getByText('Not provided')).toBeVisible()
    await expect(page.getByText('Showing 1 to 4 of 4')).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Accept selected PRNs and PERNs' })
    ).toBeVisible()

    await page
      .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
      .click()

    await expect(page).toHaveTitle(/Error: Accept or reject PRNs and PERNs/)
    await expect(page.getByRole('alert')).toContainText('There is a problem')
    await expect(
      page.getByRole('link', {
        name: 'To accept multiple PRNs or PERNs select one or more using the check boxes'
      })
    ).toBeVisible()

    await page.getByRole('checkbox').first().check()
    await page
      .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
      .click()

    await expect(page).toHaveURL(
      new RegExp(`${checkSelectionUrl.replace('?', '\\?')}$`)
    )
    await expect(page).toHaveTitle(/Check your selection before accepting/)
    await expect(
      page.getByRole('heading', {
        name: 'Check your selection before accepting',
        level: 1
      })
    ).toBeVisible()

    const plasticTable = page.getByRole('table', { name: 'Plastic' })
    await expect(plasticTable).toBeVisible()
    await expect(
      plasticTable.getByRole('row', {
        name: new RegExp(
          `${spokenNumber('PRN001')} 02 Apr 2026 Reprocessor Ltd 50`
        )
      })
    ).toBeVisible()
    await expect(
      plasticTable.getByRole('row', { name: /^Total 50/ })
    ).toBeVisible()

    await expect(
      page.getByRole('button', { name: 'Accept', exact: true })
    ).toBeEnabled()

    await page.getByRole('link', { name: spokenNumber('PRN001') }).click()
    await expect(page).toHaveURL(new RegExp(`${prnUrl.replace('?', '\\?')}$`))
    await expect(
      page.getByRole('heading', {
        name: 'Packaging waste recycling note',
        level: 1
      })
    ).toBeVisible()
    await expect(page.getByText('PRN001')).toBeVisible()

    // The PRN detail page's Back link should return to the review page the
    // user actually came from, not skip past it to the full list.
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute(
      'href',
      new RegExp(`${checkSelectionUrl.replace('?', '\\?')}$`)
    )
  })

  test('copying the PRN page returns the visible number and not its spoken copy', async ({
    page
  }) => {
    await visitAuthenticatedPath(
      page,
      `${producerPrnPath(PRODUCER_AWAITING_ACCEPTANCE_PRN_ID)}?year=${INTEGRATION_OBLIGATION_YEAR}`
    )
    await expect(page.locator('.app-spoken-digits').first()).toBeAttached()

    const copied = await page.evaluate(() => {
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('main'))
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      return selection.toString()
    })

    expect(copied).toContain('PRN001')
    expect(copied).not.toContain(spokenNumber('PRN001'))
  })

  test('names each checkbox with the spoken number', async ({ page }) => {
    await visitAuthenticatedPath(
      page,
      `${producerPrnsPath()}?year=${INTEGRATION_OBLIGATION_YEAR}`
    )

    await expect(
      page.getByRole('checkbox', {
        name: new RegExp(`^Select ${spokenNumber('PRN001')}`)
      })
    ).toHaveCount(1)
    await expect(
      page.getByRole('checkbox', { name: /^Select PRN001/ })
    ).toHaveCount(0)
  })

  test('accepts the selection and shows the confirmation', async ({ page }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}`
    const acceptedUrl = `${producerPrnsPath()}/accepted-selection?year=${year}`

    await visitAuthenticatedPath(page, listUrl)

    await page.getByRole('checkbox').first().check()
    await page
      .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
      .click()
    await expect(page).toHaveTitle(/Check your selection before accepting/)

    await page.getByRole('button', { name: 'Accept', exact: true }).click()

    await expect(page).toHaveURL(
      new RegExp(`${acceptedUrl.replace('?', '\\?')}$`)
    )
    await expect(page).toHaveTitle(/PRNs and PERNs accepted/)
    await expect(
      page.getByRole('heading', {
        name: `You’ve accepted 1 PRN or PERN towards your ${year} recycling obligations`,
        level: 1
      })
    ).toBeVisible()
    const tiles = page.getByTestId('accepted-selection-tiles')
    await expect(tiles.getByRole('listitem')).toHaveCount(1)
    await expect(tiles).toContainText('50 tonnes')
    await expect(tiles).toContainText(
      'accepted towards your recycling obligation for plastic'
    )
    await expect(
      page.getByRole('link', { name: 'Search PRNs and PERNs' })
    ).toBeVisible()

    await page
      .getByRole('button', {
        name: `View your ${year} recycling obligations progress`
      })
      .click()
    await expect(page).toHaveURL(/\/obligations\?year=/)
  })

  test('removes a PRN from the check-selection page and returns to the list when none remain', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}`

    await visitAuthenticatedPath(page, listUrl)

    await page.getByRole('checkbox').first().check()
    await page
      .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
      .click()

    await expect(page).toHaveTitle(/Check your selection before accepting/)

    await page
      .getByRole('button', {
        name: `Remove from selection ${spokenNumber('PRN001')}`
      })
      .click()

    await expect(page).toHaveURL(new RegExp(`${listUrl.replace('?', '\\?')}$`))
    await expect(page).toHaveTitle(/Accept or reject PRNs and PERNs/)
  })

  // Ticks, sorting and the filter come back with the user: from a PRN they
  // opened (the ticks are saved as they are made), and from the review page's
  // back link and Go back button (which open the first list page).
  test('keeps the ticks, sorting and filter when the user goes back to the list', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}`
    await visitAuthenticatedPath(page, listUrl)

    await Promise.all([
      page.waitForURL(/[?&]sort=TonnageDescending(&|$)/),
      page.getByLabel('Sort by').selectOption({
        label: 'Tonnage: (heaviest first)'
      })
    ])
    await Promise.all([
      page.waitForURL(/[?&]material=Plastic(&|$)/),
      page.getByLabel('Filter by').selectOption({ label: 'Plastic' })
    ])

    const tick = page.getByRole('checkbox', {
      name: new RegExp(spokenNumber('PRN001'))
    })
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes('/prns/selection') &&
          response.status() === 204
      ),
      tick.check()
    ])

    // The list as left: the year, sort and filter, and no page number (going
    // back opens the first list page).
    async function expectListAsLeft() {
      await expect(page).toHaveURL((url) => {
        const query = Object.fromEntries(url.searchParams)

        return (
          url.pathname.endsWith(producerPrnsPath()) &&
          query.year === String(year) &&
          query.sort === 'TonnageDescending' &&
          query.material === 'Plastic' &&
          query.page === undefined
        )
      })
      await expect(page.getByLabel('Sort by')).toHaveValue('TonnageDescending')
      await expect(page.getByLabel('Filter by')).toHaveValue('Plastic')
      await expect(tick).toBeChecked()
    }

    await page.getByRole('link', { name: spokenNumber('PRN001') }).click()
    await expect(
      page.getByRole('heading', {
        name: 'Packaging waste recycling note',
        level: 1
      })
    ).toBeVisible()
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expectListAsLeft()

    await page
      .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
      .click()
    await expect(page).toHaveTitle(/Check your selection before accepting/)
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expectListAsLeft()

    await page
      .getByRole('button', { name: 'Accept selected PRNs and PERNs' })
      .click()
    await expect(page).toHaveTitle(/Check your selection before accepting/)
    await page.getByRole('button', { name: 'Go back' }).click()
    await expectListAsLeft()
  })

  // Changing the sort/material selects auto-submits a full-page GET, which
  // would otherwise drop focus to the top of the reloaded document.
  test('keeps focus on the sort select after changing it reloads the page', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}`

    await visitAuthenticatedPath(page, listUrl)

    const sortSelect = page.getByLabel('Sort by')

    await Promise.all([
      page.waitForURL(/[?&]sort=TonnageDescending(&|$)/),
      sortSelect.selectOption({ label: 'Tonnage: (heaviest first)' })
    ])

    await expect(sortSelect).toBeFocused()
  })

  // On a real browser, arrow keys change a focused, closed native select
  // immediately without opening it, so each change here auto-submits its own
  // reload; a keyboard user must be able to keep adjusting their choice
  // across those reloads without losing focus. Headless Chromium doesn't
  // render that native listbox interaction, so arrow-key presses on the
  // select are a no-op here (confirmed directly: neither `locator.press`
  // nor `page.keyboard` change its value in this environment) - Playwright's
  // own recommended, cross-browser-reliable way to change a select's value
  // is `selectOption`, used below. What this test can and does verify is the
  // part that matters for the keyboard user once their choice registers: the
  // already-focused select survives two changes in a row, each triggering
  // its own full-page reload, rather than losing focus after the first one.
  test('keyboard users can finish selecting a sort option across reloads without losing focus', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}`

    await visitAuthenticatedPath(page, listUrl)

    const sortSelect = page.getByLabel('Sort by')
    await sortSelect.focus()

    await Promise.all([
      page.waitForURL(/[?&]sort=TonnageDescending(&|$)/),
      sortSelect.selectOption({ label: 'Tonnage: (heaviest first)' })
    ])
    await expect(sortSelect).toBeFocused()

    await Promise.all([
      page.waitForURL(/[?&]sort=MaterialAscending(&|$)/),
      sortSelect.selectOption({ label: 'Material (A to Z)' })
    ])
    await expect(sortSelect).toBeFocused()
  })

  // Mirrors the sort test above for the material filter select.
  test('keyboard users can finish selecting a material filter across reloads without losing focus', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}`

    await visitAuthenticatedPath(page, listUrl)

    const materialSelect = page.getByLabel('Filter by')
    await materialSelect.focus()

    await Promise.all([
      page.waitForURL(/[?&]material=Plastic(&|$)/),
      materialSelect.selectOption({ label: 'Plastic' })
    ])
    await expect(materialSelect).toBeFocused()

    await Promise.all([
      page.waitForURL(/[?&]material=Aluminium(&|$)/),
      materialSelect.selectOption({ label: 'Aluminium' })
    ])
    await expect(materialSelect).toBeFocused()
  })

  test('keeps focus on clear all after it reloads the page', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    const listUrl = `${producerPrnsPath()}?year=${year}&sort=TonnageDescending`

    await visitAuthenticatedPath(page, listUrl)

    await Promise.all([
      page.waitForURL((url) => !url.searchParams.has('sort')),
      page.getByRole('link', { name: 'Clear all' }).press('Enter')
    ])

    await expect(page.getByRole('link', { name: 'Clear all' })).toBeFocused()
  })

  // STARTUP_UTC_TIMESTAMP_OVERRIDE starts the server's UI clock at 15 Dec 2026, inside
  // the flash window for PRN004. Which PRNs flash at which dates is covered by
  // the available-acceptance-years and rendered-route tests; this journey checks
  // the rendered label, row styling and checkbox behaviour in the browser.
  test('shows the December waste flash on the list and the PRN page', async ({
    page
  }) => {
    const year = INTEGRATION_OBLIGATION_YEAR
    await visitAuthenticatedPath(page, `${producerPrnsPath()}?year=${year}`)

    const rowFor = (number) =>
      page.getByRole('row').filter({
        has: page.getByRole('link', {
          name: spokenNumber(number),
          exact: true
        })
      })
    const flashRow = rowFor('PRN004')
    const flashLabel = flashRow.getByTestId('december-waste-label')

    await expect(flashLabel).toHaveText('Can be accepted towards 2026 or 2027')
    await expect(flashLabel).toHaveClass(/flash-container--blue/)
    const flashCells = await flashRow.getByRole('cell').all()
    expect(flashCells.length).toBeGreaterThan(0)
    for (const cell of flashCells) {
      await expect(cell).toHaveClass(/december-waste-flash-row/)
    }
    // A two-year choice can't be accepted in bulk, so it has no checkbox.
    await expect(flashRow.getByRole('checkbox')).toHaveCount(0)

    const standardRow = rowFor('PRN001')
    await expect(standardRow.getByTestId('december-waste-label')).toHaveCount(0)
    await expect(standardRow.getByRole('cell').first()).not.toHaveClass(
      /december-waste-flash-row/
    )
    await expect(standardRow.getByRole('checkbox')).toHaveCount(1)

    await flashRow
      .getByRole('link', { name: spokenNumber('PRN004'), exact: true })
      .click()

    await expect(page).toHaveURL(
      new RegExp(
        `/producer/${PRODUCER_ORGANISATION_ID}/prns/${PRODUCER_DECEMBER_WASTE_PRN_ID}\\?year=${year}$`
      )
    )
    const pageLabel = page.getByTestId('december-waste-label')
    await expect(pageLabel).toHaveText('Can be accepted towards 2026 or 2027')
    await expect(pageLabel).toHaveClass(/flash-container--blue/)
  })
})
