import type { Page } from '@playwright/test'
import { BACKEND_MODE_PORT } from '../playwright.config'
import { demoIncome, demoSpending } from '../src/lib/mocks/cashflow'
import { demoRunway } from '../src/lib/mocks/runway'
import type { SwapArrival, SwapCandidate } from '../src/lib/api/backend-types'
import { test, expect, type FakeBackend } from './fixtures'

// The demo has no possible swaps, so this runs in backend mode with invented answers.
test.use({ baseURL: `http://localhost:${BACKEND_MODE_PORT}/app/` })

const WIDTHS = [320, 375, 820, 1440]
// No place to break it at.
const LONG_WORD = 'demo_name_without_a_single_space_of_48_characters'

const arrival = (id: string, symbol: string, amount: string, value: string | undefined, more: Partial<SwapArrival> = {}): SwapArrival => ({
  arrival: { eventId: id, accountName: 'Demo vault', chain: 'polygon', value, amounts: [{ symbol, amount, decimals: 6 }] },
  secondsAfter: '134',
  ...more,
})

const CANDIDATES: SwapCandidate[] = [
  {
    outflow: {
      eventId: 'out-1', accountName: LONG_WORD, chain: 'eth', executedAt: '2026-09-04T08:12:00Z', value: '50000',
      amounts: [{ symbol: 'USDX', amount: '500000000', decimals: 6 }],
    },
    arrivals: [
      arrival('in-1', 'USDY', '497250000', '49725', { suggested: true, lossValue: '275' }),
      arrival('in-2', 'DEMOLONGTICKER', '123456789012345678', '48110', { secondsAfter: '720', lossValue: '1890' }),
    ],
  },
  {
    outflow: {
      eventId: 'out-2', accountName: 'Demo wallet with an unusually long name', chain: 'arbitrum', executedAt: '2026-10-19T21:40:00Z',
      amounts: [{ symbol: 'DEMOLONGTICKER', amount: '1234567890123456789012', decimals: 18 }],
    },
    arrivals: [arrival('in-3', 'DCOIN', '1200000000', undefined), arrival('in-4', 'USDY', '42000000', '4200', { secondsAfter: '45' })],
  },
]

/** Confirming takes a pair off the list and out of the sums, as the backend does. */
function answer(backend: FakeBackend) {
  const left = new Map(CANDIDATES.map((c) => [c.outflow.eventId, c]))
  const possible = () => ({
    events: left.size,
    value: left.has('out-1') ? '50000' : '0',
    unvaluedEvents: left.has('out-2') ? 1 : 0,
  })
  const widgets = [{ id: 'r', type: 'runway', params: {}, order: 0, size: 'm' }]
  Object.assign(backend.answers, {
    GetSetting: () => ({ setting: { key: 'dashboard.v1', value: JSON.stringify({ version: 1, widgets }) } }),
    GetIncomeReport: (b: { from: string; to: string }) => demoIncome(b.from, b.to),
    GetSpendingReport: (b: { from: string; to: string }) => ({ ...demoSpending(b.from, b.to), possibleSwaps: possible() }),
    GetRunway: () => ({
      ...demoRunway,
      burn: { ...demoRunway.burn, possibleSwaps: possible(), observedPossibleSwapValue: left.has('out-1') ? '10000' : '0' },
    }),
    ListSwapCandidates: () => ({ searchEnabled: true, valueDecimals: 2, candidates: [...left.values()] }),
    ConfirmSwap: (b: { outflowEventId: string; arrivalEventId: string; dryRun?: boolean }) => {
      const swap = left.get(b.outflowEventId)!
      if (b.dryRun === false) left.delete(b.outflowEventId)
      return { dryRun: b.dryRun, valueDecimals: 2, swap: { ...swap, arrivals: swap.arrivals?.filter((a) => a.arrival.eventId === b.arrivalEventId) } }
    },
    ListExpenseCategories: () => ({
      categories: [
        ...['Fiat / cash', 'Housing', 'Food', 'Transport', 'Subscriptions', 'Travel', 'Health', 'Other'].map((name) => ({ id: name, name, system: true })),
        { id: 'long', name: `A demo subcategory ${LONG_WORD}`, parentId: 'Subscriptions' },
      ],
    }),
    ClassifyOutflows: (b: { classifications: { eventId: string; kind: string; categoryId: string }[]; dryRun?: boolean }) => {
      const [item] = b.classifications
      if (!left.has(item.eventId) || item.kind !== 'EXPENSE_KIND_SPEND') return { items: [{ eventId: item.eventId, error: 'outflow event not found' }] }
      if (b.dryRun === false) left.delete(item.eventId)
      return { dryRun: b.dryRun, items: [item] }
    },
  })
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

/** Whole on the screen, and nothing sticks out of it. */
async function expectFits(page: Page, width: number) {
  const dialog = page.getByRole('dialog')
  const box = (await dialog.boundingBox())!
  expect.soft(box.x).toBeGreaterThanOrEqual(0)
  expect.soft(box.x + box.width).toBeLessThanOrEqual(width)
  expect.soft(box.y).toBeGreaterThanOrEqual(0)
  expect.soft(box.y + box.height).toBeLessThanOrEqual(900)
  expect.soft(await dialog.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0)
}

for (const width of WIDTHS) {
  test(`a possible swap is found from the runway and confirmed at ${width} px`, async ({ page, backend }) => {
    test.setTimeout(120_000) // the dev server compiles a page on the first visit
    answer(backend)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('')
    await expect(page.getByText('$100.00 of it may be swaps')).toBeVisible({ timeout: 60_000 })
    expect.soft(await sideways(page)).toBeLessThanOrEqual(0)

    await page.getByRole('link', { name: 'See the list' }).click()
    const swaps = page.getByRole('region', { name: 'Possible swaps' })
    const heading = swaps.getByRole('heading')
    await expect(heading).toBeInViewport({ timeout: 60_000 })
    // Not under the header or the menu of a phone: both stay on top.
    await expect
      .poll(() => heading.evaluate((h) => {
        const { left, top } = h.getBoundingClientRect()
        return document.elementFromPoint(left + 5, top + 3) === h
      }))
      .toBe(true)
    expect.soft(await sideways(page)).toBeLessThanOrEqual(0)

    await swaps.getByRole('button', { name: /^Check 500 USDX/ }).focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('group', { name: 'Plan' })).toContainText('will fall by $500.00')
    await expectFits(page, width)

    await dialog.getByRole('button', { name: 'Yes, my own swap' }).click()
    await expect(dialog).toBeHidden()
    await expect(swaps.getByRole('button', { name: /^Check 500 USDX/ })).toBeHidden()
    await expect(swaps.getByRole('status')).toHaveText('Confirmed: 500 USDX is recorded as your own transfer.')
    await expect(heading).toBeFocused()
    await expect(page.getByText('of it may be swaps')).toBeHidden()
  })

  test(`a possible swap is recorded as spending by keyboard at ${width} px`, async ({ page, backend }) => {
    test.setTimeout(120_000)
    answer(backend)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('cashflow')
    const swaps = page.getByRole('region', { name: 'Possible swaps' })
    const button = swaps.getByRole('button', { name: /^It was spending: 500 USDX/ })
    await expect(button).toBeVisible({ timeout: 60_000 })
    expect.soft(await sideways(page)).toBeLessThanOrEqual(0)

    await button.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('combobox', { name: 'Category' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('option', { name: 'Fiat / cash' })).toBeVisible()
    const options = (await page.getByRole('listbox').boundingBox())!
    expect.soft(options.x).toBeGreaterThanOrEqual(0)
    expect.soft(options.x + options.width).toBeLessThanOrEqual(width)
    // At a pace of hands: the list moves the focus by a timer after each letter.
    await page.keyboard.type('Subscriptions: A', { delay: 40 })
    await expect(page.getByRole('option', { name: /^Subscriptions: A/ })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog.getByRole('group', { name: 'Plan' })).toContainText('recorded as spending under Subscriptions: A demo')
    await expectFits(page, width)

    await dialog.getByRole('button', { name: 'Yes, it was spending' }).focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    await expect(button).toBeHidden()
    await expect(swaps.getByRole('status')).toContainText('Recorded: 500 USDX is spending under Subscriptions: A demo')
    await expect(swaps.getByRole('heading')).toBeFocused()
    expect.soft(await sideways(page)).toBeLessThanOrEqual(0)
  })
}
