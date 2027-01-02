import type { Page } from '@playwright/test'
import { BACKEND_MODE_PORT } from '../playwright.config'
import { demoPayouts } from '../src/lib/mocks/payouts'
import { demoRunway } from '../src/lib/mocks/runway'
import { demoYieldAlerts, demoYieldRates } from '../src/lib/mocks/yields'
import type { GetHeatmapResponse, YieldKind } from '../src/lib/api/backend-types'
import { test, expect, type FakeBackend } from './fixtures'

// Nothing may leave its card, at any card size, from a phone to a desktop. The
// demo has no names, prices or history, so this runs in backend mode with
// invented answers.
test.use({ baseURL: `http://localhost:${BACKEND_MODE_PORT}/app/` })

// 768 is the narrowest card there is: the menu and the second column have both
// just appeared.
const WIDTHS = [320, 390, 695, 768, 820, 1024, 1280, 1440, 1920]

const HOLDINGS: [symbol: string, name: string, price: number, change?: number][] = [
  ['BTC', 'Bitcoin', 49524, 5.6],
  ['ETH', 'Ethereum', 1572.37, -0.9],
  ['DEMOLONGTICKER', 'Demo Token With An Unusually Long Name', 0.87, -13.9],
  ['DEMO', 'Demo International Holdings Corporation', 1234567.89, 11111.9],
  ['USDX', 'Demo Dollar', 1, 0],
  ['NEWX', 'Demo Asset Without History', 60.59],
]

const nodes = HOLDINGS.map(([label, , price, colorValue], i) => ({
  id: label,
  assetId: label,
  label,
  size: 9000 - i * 1000,
  price,
  colorValue,
  byLiquidity: [
    { liquidity: 'liquid', size: 5000 - i * 1000 },
    { liquidity: 'staked', size: 4000 },
  ],
  members:
    label === 'ETH'
      ? [
          { assetId: 'ETH', label: 'ETH', size: 5000 },
          { assetId: 'WETH', label: 'WETH', size: 3000 },
        ]
      : [{ assetId: label, label, size: 9000 - i * 1000 }],
}))

const heatmap: GetHeatmapResponse = {
  quoteAssetId: 'usd',
  nodes,
  coverage: { pricedCount: 6, unpricedCount: 103, pricesAsOf: '2026-01-01T03:31:00Z' },
  breadth: {
    upCount: 2,
    pricedCount: 6,
    unpricedCount: 103,
    noHistoryCount: 1,
    staleCount: 1,
    weightedChangePct: 1.2,
    best: { nodeId: 'DEMO', label: 'DEMO', changePct: 11111.9 },
    worst: { nodeId: 'DEMOLONGTICKER', label: 'DEMOLONGTICKER', changePct: -13.9, stale: true },
  },
}

const TYPES = ['portfolio-value', 'interest-rates', 'top-holdings', 'heatmap', 'runway', 'yields', 'payouts']

/** The demo's payouts with a ticker, a name and an amount as long as they come. */
function longPayouts(days: number) {
  const answer = demoPayouts(days)
  return {
    ...answer,
    payouts: answer.payouts?.map((p) => (p.currency === 'USD' ? { ...p, amountIfHeld: '1234567890.12' } : p)),
    papers: answer.papers?.map((p) =>
      p.symbol === 'DEMO-S2' ? { ...p, symbol: 'DEMOLONGTICKER', name: 'Demo International Holdings Corporation' } : p
    ),
  }
}

function answer(backend: FakeBackend, size: string) {
  const widgets = TYPES.map((type, order) => ({ id: type, type, params: {}, order, size }))
  Object.assign(backend.answers, {
    GetSetting: () => ({ setting: { key: 'dashboard.v1', value: JSON.stringify({ version: 1, widgets }) } }),
    GetHeatmap: () => heatmap,
    ListAssets: () => ({ assets: HOLDINGS.map(([id, name]) => ({ id, name, symbol: id, tags: [] })) }),
    ListPriceHistory: () => ({
      prices: Array.from({ length: 40 }, (_, i) => ({
        timestamp: new Date(Date.UTC(2026, 0, 1, i)).toISOString(),
        last: String(100 + ((i * 7) % 11)),
        decimals: 0,
      })),
    }),
    CalculatePortfolioValue: () => ({
      totalValueAmount: '1234567890',
      decimals: 2,
      excludedCount: 451,
      excludedValueAmount: '4200000',
    }),
    GetMacroRates: () => ({
      series: [
        { series: 'fed_funds', available: true, value: '4.14', observationDate: '2026-01-01', source: 'fred' },
        { series: 'cbr_key_rate', available: true, value: '14.25', observationDate: '2026-01-01', source: 'cbr' },
      ],
    }),
    GetRunway: () => demoRunway,
    GetYieldRates: async (body: Record<string, unknown>) => {
      const answer = await demoYieldRates(body.kinds as YieldKind[], '')
      // The demo's coins under this map's ids, the longest names among them.
      const ids: Record<string, string> = { tether: 'DEMOLONGTICKER', ethereum: 'ETH', 'usd-coin': 'DEMO' }
      const ours = (id = '') => ids[id] ?? id
      return {
        ...answer,
        rates: answer.rates?.map((r) => (r.pool ? { ...r, pool: { ...r.pool, assetId: ours(r.pool.assetId) } } : r)),
        assetMatches: answer.assetMatches && {
          assets: answer.assetMatches.assets?.map((a) => ({ ...a, assetId: ours(a.assetId) })),
        },
      }
    },
    GetYieldAlerts: () => demoYieldAlerts,
    GetUpcomingPayouts: (body: Record<string, unknown>) => longPayouts(Number(body.days)),
  })
}

/** What sticks out of its card, and where the columns of a table touch. */
function layoutFaults(page: Page) {
  return page.evaluate((types) => {
    const faults: string[] = []
    // Where the text is drawn, not the box it was given.
    const inkOf = (node: Node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return [...range.getClientRects()].filter((r) => r.width > 0)
    }
    const cards = [...document.querySelectorAll<HTMLElement>('main .grid > div > div > *')]
    if (cards.length !== types.length) faults.push(`${cards.length} cards instead of ${types.length}`)
    cards.forEach((card, i) => {
      const box = card.getBoundingClientRect()
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const el = node instanceof Element ? node : node.parentElement!
        // A tooltip lies over the page. Clipped text is cut at a box that is
        // itself checked, and so is what a treemap draws.
        if (el.closest('[role=tooltip]') || el.parentElement?.closest('svg')) continue
        if (!(node instanceof Element) && getComputedStyle(el).overflowX !== 'visible') continue
        // Text keeps off the border too; a box may touch it.
        const [rects, inset] = node instanceof Element ? [[node.getBoundingClientRect()], -1] : [inkOf(node), 8]
        if (rects.some((r) => r.width > 0 && (r.right > box.right - inset || r.left < box.left + inset))) {
          faults.push(`${types[i]}: <${el.tagName.toLowerCase()}> "${el.textContent?.slice(0, 40)}" leaves the card`)
        }
      }
    })
    // The words of a treemap tile stay inside the tile.
    for (const tile of document.querySelectorAll('main svg g:has(> rect)')) {
      const box = tile.querySelector('rect')!.getBoundingClientRect()
      const texts = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT)
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        const el = text.parentElement!
        const drawn = el instanceof HTMLElement && getComputedStyle(el).overflowX !== 'visible' ? [el.getBoundingClientRect()] : inkOf(text)
        if (drawn.some((r) => r.left < box.left || r.right > box.right)) faults.push(`"${text.textContent}" leaves its tile`)
      }
    }
    for (const row of document.querySelectorAll('main table tbody tr')) {
      const drawn = [...row.querySelectorAll('svg')].map((svg) => svg.getBoundingClientRect())
      const texts = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
      for (let text = texts.nextNode(); text; text = texts.nextNode()) {
        const el = text.parentElement!
        if (el.closest('[role=tooltip]')) continue
        // Text cut to an ellipsis reports itself twice, whole and cut: take its box.
        drawn.push(...(getComputedStyle(el).overflowX === 'visible' ? inkOf(text) : [el.getBoundingClientRect()]))
      }
      const seen = drawn.filter((r) => r.width > 0).sort((a, b) => a.left - b.left)
      const touching = seen.some((a, i) =>
        seen.slice(i + 1).some((b) => b.left - a.right < 3 && b.top < a.bottom - 2 && a.top < b.bottom - 2)
      )
      if (touching) faults.push(`columns touch in "${row.textContent}"`)
    }
    if (document.documentElement.scrollWidth > window.innerWidth) faults.push('the page scrolls sideways')
    return faults
  }, TYPES)
}

for (const size of ['s', 'm', 'l']) {
  test(`dashboard widgets of size ${size} keep to their cards`, async ({ page, backend }) => {
    test.setTimeout(120_000) // the dev server compiles the page on the first visit
    answer(backend, size)
    await page.goto('')
    await expect(page.getByText('$49,524.00')).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle')

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 1200 })
      await page.waitForTimeout(300) // the treemap follows its box
      expect.soft(await layoutFaults(page), `at ${width} px`).toEqual([])
    }
  })
}

test('the yields page fits its width, in both themes', async ({ page, backend }) => {
  test.setTimeout(120_000)
  answer(backend, 'm')
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('yields')
      await expect(page.getByText('DEMOLONGTICKER').first()).toBeVisible({ timeout: 60_000 })
      for (const tab of ['For my assets', 'Market']) {
        await page.getByRole('tab', { name: tab }).click()
        await expect(page.getByRole('table').first()).toBeVisible()
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        expect.soft(wide, `${tab} at ${width} px, ${colorScheme}`).toBeLessThanOrEqual(0)
      }
    }
  }
})

test('the payouts widget works on a phone, by keyboard, in both themes', async ({ page, backend }) => {
  test.setTimeout(120_000)
  answer(backend, 'm')
  const widgets = [{ id: 'p', type: 'payouts', params: { portfolioId: '', days: '90' }, order: 0, size: 'm' }]
  backend.answers.GetSetting = () => ({ setting: { key: 'dashboard.v1', value: JSON.stringify({ version: 1, widgets }) } })
  await page.setViewportSize({ width: 375, height: 1000 })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await page.goto('')
    const rows = page.getByRole('list', { name: 'Payouts by date' }).getByRole('listitem')
    await expect(rows).toHaveCount(5, { timeout: 60_000 })

    // What a finger has to hit.
    const more = page.getByRole('button', { name: /^Show all/ })
    const targets = [more, ...(await page.locator('main summary').all())]
    expect(targets).toHaveLength(4)
    for (const target of targets) expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(24)
    await more.focus()
    await page.keyboard.press('Enter')
    await expect(rows).toHaveCount(7)
    const offers = page.getByText(/^Bond offers, not payouts/)
    await offers.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('No money is paid by the offer alone.')).toBeVisible()
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect.soft(wide, colorScheme).toBeLessThanOrEqual(0)

    await rows.first().getByRole('link', { name: 'DEMO-S1' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/app\/assets\/demo-s1$/)
  }
})

// Screen and card widths. 768 and 820 are tablets, where the menu and the second
// column make the card narrower than on a phone.
const PAYOUT_CARDS = [[768, 220], [820, 246], [312, 280], [375, 343], [395, 363], [1024], [1440]]

for (const size of ['s', 'm']) {
  test(`the payouts widget of size ${size} keeps amounts, dates and paper codes whole`, async ({ page, backend }) => {
    test.setTimeout(120_000)
    answer(backend, size)
    backend.answers.GetUpcomingPayouts = (body: Record<string, unknown>) => bondPayouts(Number(body.days))
    await page.goto('')
    const card = page.locator('main .grid > div > div > *').nth(TYPES.indexOf('payouts'))
    await expect(card.getByText('123,456.78 RUB').first()).toBeVisible({ timeout: 60_000 })
    await card.getByRole('button', { name: /^Show/ }).click()
    for (const summary of await card.locator('summary').all()) await summary.click()

    for (const [width, cardWidth] of PAYOUT_CARDS) {
      await page.setViewportSize({ width, height: 1200 })
      await page.waitForTimeout(300) // the treemap beside it follows its box
      if (cardWidth) expect.soft((await card.boundingBox())?.width, `the card at ${width} px`).toBe(cardWidth)
      expect.soft(await card.evaluate(textFaults), `at ${width} px`).toEqual([])
    }
  })
}

/** The demo's payouts with six-digit amounts, a bond with a code for a name, and names of one long word. */
function bondPayouts(days: number) {
  const answer = demoPayouts(days)
  const papers: Record<string, { symbol: string; name: string }> = {
    'demo-b1': { symbol: 'RU000A0DEMO1', name: '' },
    'demo-b2': { symbol: '', name: 'DEMO-CAPITAL-HOLDING-001P-15' },
    'demo-f1': { symbol: '', name: 'DEMO-INTERNATIONAL-CAPITAL-HOLDING-CORPORATION-001P-15' },
  }
  return {
    ...answer,
    payouts: answer.payouts?.map((p) => (p.amountIfHeld ? { ...p, amountIfHeld: '123456.78' } : p)),
    papers: answer.papers?.map((p) => ({ ...p, ...papers[p.assetId] })),
  }
}

/** Dates, codes and amounts on two lines though one has room, text cut off or out of the card, orphaned punctuation. */
function textFaults(card: Element) {
  const faults: string[] = []
  const box = card.getBoundingClientRect()
  const row = card.querySelector('[aria-label="Payouts by date"] li')!.getBoundingClientRect()
  const inkOf = (text: Node, from: number, to: number) => {
    const range = document.createRange()
    range.setStart(text, from)
    range.setEnd(text, to)
    return [...range.getClientRects()].filter((r) => r.width > 0)
  }
  const tokens = /\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b|RU000A\w+|\$[\d,.]*\d|[\d,]+\.\d+ [A-Z]{3}/g
  const texts = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    const words = text.textContent!
    const ink = inkOf(text, 0, words.length)
    if (ink.some((r) => r.left < box.left + 8 || r.right > box.right - 8)) faults.push(`"${words}" leaves the card`)
    for (let el = text.parentElement!; el !== card; el = el.parentElement!) {
      const clip = el.getBoundingClientRect()
      if (getComputedStyle(el).overflowX !== 'visible' && ink.some((r) => r.right > clip.right + 1)) faults.push(`"${words}" is cut off`)
    }
    for (const match of words.matchAll(tokens)) {
      const rects = inkOf(text, match.index, match.index + match[0].length)
      const lines = new Set(rects.map((r) => Math.round(r.top))).size
      const length = rects.reduce((sum, r) => sum + r.width, 0)
      if (lines > 1 && length <= row.width) faults.push(`"${match[0]}" is broken`)
    }
    if (/^[,.;:)]/.test(words) && Math.abs(inkOf(text, 0, 1)[0].left - row.left) < 1) faults.push(`"${words}" begins a line`)
  }
  if (document.documentElement.scrollWidth > window.innerWidth) faults.push('the page scrolls sideways')
  return faults
}
