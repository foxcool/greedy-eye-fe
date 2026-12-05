import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Asset, AssetExternalRef } from '@/lib/api/backend-types'
import { AssetCell, ExternalAssetLink } from './asset-cell'

vi.mock('@/lib/config/data-source', () => ({ DEMO_MODE: false, USE_BACKEND: true }))

const address = '0xAbCd00000000000000000000000000000000Ef12'

function asset(symbol: string): Asset {
  return {
    id: 'a1',
    symbol,
    name: symbol,
    type: 'ASSET_TYPE_CRYPTOCURRENCY',
    tags: [`contract:${address}`],
    createdAt: '',
    updatedAt: '',
  }
}

describe('AssetCell', () => {
  it('shows the full contract, copyable and linked, next to a label cut from it', () => {
    const a = asset('0xAbCd..Ef12')
    render(<AssetCell assetId={a.id} asset={a} symbol={a.symbol!} name={a.name} />)

    expect(screen.getByText(address)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument()
    // The tag carries no chain, so the link searches every explorer.
    expect(screen.getByRole('link', { name: 'Contract on a block explorer' })).toHaveAttribute(
      'href',
      `https://blockscan.com/address/${address}`
    )
  })

  it('keeps a real ticker to its symbol and name', () => {
    const a = asset('USDC')
    render(<AssetCell assetId={a.id} asset={a} symbol={a.symbol!} name="USD Coin" />)

    expect(screen.getByText('USDC')).toBeInTheDocument()
    expect(screen.queryByText(address)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy' })).not.toBeInTheDocument()
  })
})

function geckoRef(coinId: string): AssetExternalRef {
  return { id: `r-${coinId}`, assetId: 'a1', source: 'coingecko', ref: coinId, origin: 'seed', createdAt: '' }
}

function listed(symbol: string, refs: AssetExternalRef[], tags: string[] = []): Asset {
  return {
    id: `id-${symbol}`,
    symbol,
    name: symbol,
    type: 'ASSET_TYPE_CRYPTOCURRENCY',
    market: 'crypto',
    tags,
    externalRefs: refs,
    createdAt: '',
    updatedAt: '',
  }
}

describe('ExternalAssetLink', () => {
  it.each([
    ['BTC', 'bitcoin'],
    ['ETH', 'ethereum'],
    ['USDT', 'tether'],
  ])('links %s to CoinGecko through its bound coin id', (symbol, coinId) => {
    render(<ExternalAssetLink asset={listed(symbol, [geckoRef(coinId)])} />)
    expect(screen.getByRole('link', { name: `${symbol} on CoinGecko` })).toHaveAttribute(
      'href',
      `https://www.coingecko.com/en/coins/${coinId}`
    )
  })

  it('reads the coingecko namespace in any case', () => {
    const ref = { ...geckoRef('bitcoin'), source: 'CoinGecko' }
    render(<ExternalAssetLink asset={listed('BTC', [ref])} />)
    expect(screen.getByRole('link', { name: 'BTC on CoinGecko' })).toHaveAttribute(
      'href',
      'https://www.coingecko.com/en/coins/bitcoin'
    )
  })

  it('never links a per-contract USDT to CoinGecko by its ticker', () => {
    render(<ExternalAssetLink asset={listed('USDT', [], [`contract:${address}`])} />)
    expect(screen.queryByRole('link', { name: /CoinGecko/ })).not.toBeInTheDocument()
    // Its contract is still reachable.
    expect(screen.getByRole('link', { name: 'USDT on a block explorer' })).toHaveAttribute(
      'href',
      `https://blockscan.com/address/${address}`
    )
  })

  it('renders nothing for an unbound asset with no contract (AAVE)', () => {
    const { container } = render(<ExternalAssetLink asset={listed('AAVE', [])} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('ignores refs in other namespaces', () => {
    const onchain = { ...geckoRef('x'), source: 'onchain:eth', ref: address }
    render(<ExternalAssetLink asset={listed('ETH', [onchain])} />)
    expect(screen.queryByRole('link', { name: /CoinGecko/ })).not.toBeInTheDocument()
  })
})
