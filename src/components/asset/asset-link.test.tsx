import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AssetLink } from './asset-link'

const linkProps: Array<Record<string, unknown>> = []

vi.mock('next/link', () => ({
  default: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => {
    linkProps.push(props)
    return <a href={props.href as string}>{children}</a>
  },
}))

vi.mock('@/lib/assets/links', () => ({ assetCardHref: (id?: string) => (id ? `/assets/${id}` : undefined) }))

describe('AssetLink', () => {
  it('does not prefetch the card, since a list renders one link per row', () => {
    render(<AssetLink assetId="a1">BTC</AssetLink>)
    expect(linkProps.at(-1)).toMatchObject({ href: '/assets/a1', prefetch: false })
  })
})
