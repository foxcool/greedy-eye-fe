import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Asset, Holding } from '@/lib/api/backend-types'
import { useSetAssetVerdict } from '@/hooks/use-assets'
import { useUpdateHolding } from '@/hooks/use-holdings'
import { RelatedSection } from './related-section'

const auth = vi.hoisted(() => ({ isAdmin: false }))
vi.mock('@/lib/auth/auth-context', () => ({ useAuth: () => auth }))
vi.mock('@/lib/config/data-source', () => ({ USE_BACKEND: true, DEMO_MODE: false }))

const row = (id: string, symbol: string, name: string, over: Partial<Asset> = {}): Asset => ({
  id, symbol, name, type: 'ASSET_TYPE_CRYPTOCURRENCY', market: 'crypto', tags: [], createdAt: '', updatedAt: '', ...over,
})
const gold = row('id-gold', 'GLD', 'Test Gold')
const peg = row('id-peg', 'XGLD', 'Pegged Test Gold')
const iou = row('id-iou', 'IGLD', 'Test Gold IOU')
const member: Asset = { ...peg, underlyingAssetId: gold.id, underlying: gold }
const canonical: Asset = { ...gold, members: [peg, iou] }

const holding = (id: string, assetId: string, amount: string, decimals: number): Holding => ({
  id, assetId, amount, decimals, accountId: 'acc', createdAt: '', updatedAt: '',
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Body = Record<string, unknown>
let answers: Record<string, (body: Body) => Response | Promise<Response>>

const callsTo = (rpc: string): Body[] =>
  vi.mocked(fetch).mock.calls
    .filter(([url]) => String(url).endsWith(`/${rpc}`))
    .map(([, init]) => JSON.parse(String(init?.body)))

let client: QueryClient

beforeEach(() => {
  auth.isAdmin = false
  answers = {
    // Two pages, and two scales: 8 decimals and 18.
    ListHoldings: ({ pageToken }) =>
      pageToken
        ? json({ holdings: [holding('h2', peg.id, '200000000000000003', 18)] })
        : json({ holdings: [holding('h1', gold.id, '123400000001', 8)], nextPageToken: 'p2' }),
    // Of no interest here; refused, as a backend up to 0.38 does.
    CalculatePortfolioValue: () => json({ code: 'invalid_argument', message: 'portfolio_id is required' }, 400),
    ListAssets: () => json({ assets: [gold, peg, iou] }),
    GetHeatmap: () =>
      json({
        nodes: [{
          id: gold.id, assetId: gold.id, size: 500,
          members: [{ assetId: gold.id, size: 300 }, { assetId: peg.id, size: 200.5 }],
        }],
      }),
  }
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const rpc = String(url).split('/').pop()!
    return answers[rpc]?.(JSON.parse(String(init?.body))) ?? json({})
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

function renderCard(asset: Asset, extra?: React.ReactNode) {
  return render(
    <QueryClientProvider client={client}>
      <RelatedSection asset={asset} />
      {extra}
    </QueryClientProvider>
  )
}

const fact = async (label: string) => (await screen.findByText(label)).closest('div')!

describe('RelatedSection rows', () => {
  it('shows a member its canonical asset, linked to its card', async () => {
    renderCard(member)
    expect(screen.getByText('Canonical asset')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'GLD — Test Gold' })).toHaveAttribute('href', `/assets/${gold.id}`)
    expect(screen.queryByText('Linked asset')).toBeNull()
    await fact('Quantity, whole group')
    // The group is asked for by its canonical asset, not by the row on screen.
    expect(callsTo('ListHoldings')[0]).toMatchObject({ canonicalAssetId: gold.id })
  })

  it('shows a canonical asset its members, each linked to its card', async () => {
    renderCard(canonical)
    expect(screen.getAllByText('Linked asset')).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'XGLD — Pegged Test Gold' })).toHaveAttribute('href', `/assets/${peg.id}`)
    expect(screen.getByRole('link', { name: 'IGLD — Test Gold IOU' })).toHaveAttribute('href', `/assets/${iou.id}`)
    await fact('Quantity, whole group')
    expect(callsTo('ListHoldings')[0]).toMatchObject({ canonicalAssetId: gold.id })
  })

  it('keeps the block and says so when the canonical asset did not load', () => {
    renderCard({ ...member, underlying: undefined })
    expect(screen.getByText('Its details did not load.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Asset …/ })).toHaveAttribute('href', `/assets/${gold.id}`)
  })

  it('draws nothing for an unlinked asset and reads no holdings', () => {
    const { container } = renderCard(gold)
    expect(container).toBeEmptyDOMElement()
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('RelatedSection group position', () => {
  it('sums every page across decimals exactly, leaving out portfolios excluded from totals', async () => {
    renderCard(canonical)
    // 1234.00000001 at 8 decimals plus 0.200000000000000003 at 18.
    expect(await fact('Quantity, whole group')).toHaveTextContent('1,234.200000010000000003')
    await waitFor(async () => expect(await fact('Value, whole group')).toHaveTextContent('$500.50'))
    expect(callsTo('ListHoldings').map((b) => b.pageToken)).toEqual([undefined, 'p2'])
    expect(callsTo('ListHoldings').every((b) => b.omitExcludedFromTotals === true)).toBe(true)
  })

  it('names an unpriced holding next to the value', async () => {
    answers.ListHoldings = () =>
      json({ holdings: [holding('h1', gold.id, '3', 0), holding('h3', iou.id, '25', 1)] })
    renderCard(canonical)
    await waitFor(async () =>
      expect(await fact('Value, whole group')).toHaveTextContent('$300.00without 2.5 IGLD: no usable price'))
  })

  it('does not turn a failed value read into a number', async () => {
    answers.GetHeatmap = () => json({ message: 'down' }, 500)
    renderCard(canonical)
    await waitFor(async () => expect(await fact('Value, whole group')).toHaveTextContent('could not be loaded'))
    expect(await fact('Quantity, whole group')).toHaveTextContent('1,234.2')
  })

  it('drops the previous value when its refresh fails', async () => {
    renderCard(canonical)
    await waitFor(async () => expect(await fact('Value, whole group')).toHaveTextContent('$500.50'))
    answers.GetHeatmap = () => json({ message: 'down' }, 500)
    client.invalidateQueries({ queryKey: ['heatmap'] })
    await waitFor(async () => expect(await fact('Value, whole group')).toHaveTextContent('could not be loaded'))
    expect(await fact('Value, whole group')).not.toHaveTextContent('$')
  })

  it('says how many holdings are left out as excluded', async () => {
    answers.ListHoldings = () =>
      json({ holdings: [holding('h1', gold.id, '3', 0), { ...holding('h2', peg.id, '4', 0), excluded: true }] })
    renderCard(canonical)
    expect(await fact('Quantity, whole group')).toHaveTextContent(/group3$/)
    expect(screen.getByText('1 holding excluded from totals is not in these figures.')).toBeInTheDocument()
  })

  it('re-reads the value after a holding or a verdict changes what counts', async () => {
    function Writes() {
      const update = useUpdateHolding()
      const verdict = useSetAssetVerdict()
      return (
        <>
          <button onClick={() => update.mutate({ id: 'h1', excluded: true })}>exclude</button>
          <button onClick={() => verdict.mutate({ id: peg.id, verdict: 'scam' })}>condemn</button>
        </>
      )
    }
    renderCard(canonical, <Writes />)
    await fact('Value, whole group')
    await waitFor(() => expect(callsTo('GetHeatmap')).toHaveLength(1))
    await userEvent.click(screen.getByText('exclude'))
    await waitFor(() => expect(callsTo('GetHeatmap')).toHaveLength(2))
    await userEvent.click(screen.getByText('condemn'))
    await waitFor(() => expect(callsTo('GetHeatmap')).toHaveLength(3))
  })
})

describe('RelatedSection admin actions', () => {
  it('offers no action to a non-admin on either side of a link', () => {
    renderCard(member)
    renderCard(canonical)
    expect(screen.getAllByText('Related')).toHaveLength(2)
    expect(screen.queryByRole('button')).toBeNull()
  })

  async function openLinkAndPick() {
    auth.isAdmin = true
    renderCard(peg)
    await userEvent.click(screen.getByRole('button', { name: 'Link to an asset…' }))
    const commit = screen.getByRole('button', { name: 'Link' })
    expect(commit).toBeDisabled()
    fireEvent.change(screen.getByRole('combobox', { name: 'Search the canonical asset' }), { target: { value: 'gold' } })
    await userEvent.click(await screen.findByRole('option', { name: /^GLD/ }))
    return commit
  }

  it('shows the link plan and writes only after confirmation, then refreshes the reads', async () => {
    answers.LinkAsset = ({ dryRun }) => json({ dryRun, changed: true, asset: peg, underlying: gold })
    const stale = [['asset', gold.id], ['assets', 'search'], ['holdings', 'all'], ['heatmap', 'balance']]
    stale.forEach((key) => client.setQueryData(key, {}))
    const commit = await openLinkAndPick()

    expect(await screen.findByRole('group', { name: 'Plan' }))
      .toHaveTextContent('XGLD — Pegged Test Gold will be shown together with GLD — Test Gold')
    expect(callsTo('LinkAsset')).toEqual([{ assetId: peg.id, underlyingAssetId: gold.id, dryRun: true }])

    await userEvent.click(commit)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(callsTo('LinkAsset').slice(1)).toEqual([{ assetId: peg.id, underlyingAssetId: gold.id, dryRun: false }])
    for (const key of stale) expect(client.getQueryState(key)?.isInvalidated, key.join()).toBe(true)
  })

  it('shows a refusal in the backend words and writes nothing', async () => {
    answers.LinkAsset = () =>
      json({ code: 'failed_precondition', message: 'underlying asset is itself linked; link to that asset instead' }, 400)
    const commit = await openLinkAndPick()
    expect(await screen.findByRole('alert')).toHaveTextContent('is itself linked; link to that asset instead')
    expect(commit).toBeDisabled()
    expect(callsTo('LinkAsset').map((b) => b.dryRun)).toEqual([true])
  })

  it('cannot confirm a plan that is being asked for again, nor one the backend now refuses', async () => {
    answers.LinkAsset = () => json({ dryRun: true, changed: true, asset: peg, underlying: gold })
    const commit = await openLinkAndPick()
    await waitFor(() => expect(commit).toBeEnabled())

    let answer!: (r: Response) => void
    answers.LinkAsset = () => new Promise<Response>((resolve) => { answer = resolve })
    client.invalidateQueries({ queryKey: ['asset-link-plan'] })
    await waitFor(() => expect(commit).toBeDisabled())

    answer(json({ code: 'failed_precondition', message: 'asset is quarantined' }, 400))
    expect(await screen.findByRole('alert')).toHaveTextContent('asset is quarantined')
    expect(commit).toBeDisabled()
  })

  it('has nothing to confirm when the plan changes nothing', async () => {
    answers.LinkAsset = () => json({ dryRun: true, asset: peg, underlying: gold })
    const commit = await openLinkAndPick()
    expect(await screen.findByRole('group', { name: 'Plan' })).toHaveTextContent('linked already')
    expect(commit).toBeDisabled()
  })

  it.each([
    ['member', member],
    ['canonical asset', canonical],
  ])('unlinks the member from the card of the %s, after its plan is confirmed', async (_side, asset) => {
    auth.isAdmin = true
    answers.UnlinkAsset = ({ dryRun }) => json({ dryRun, changed: true, previousUnderlyingAssetId: gold.id })
    renderCard(asset)
    expect(screen.queryByRole('button', { name: 'Link to an asset…' })).toBeNull()
    await userEvent.click(screen.getAllByRole('button', { name: 'Unlink' })[0])

    const dialog = screen.getByRole('dialog', { name: 'Unlink XGLD — Pegged Test Gold?' })
    await within(dialog).findByRole('group', { name: 'Plan' })
    expect(callsTo('UnlinkAsset')).toEqual([{ assetId: peg.id, dryRun: true }])

    await userEvent.click(within(dialog).getByRole('button', { name: 'Unlink' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(callsTo('UnlinkAsset').slice(1)).toEqual([{ assetId: peg.id, dryRun: false }])
  })
})
