import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { PatCreatedPanel } from './pat-created-panel'

afterEach(() => vi.unstubAllEnvs())

const show = (address: string) => {
  vi.stubEnv('NEXT_PUBLIC_API_URL', address)
  render(<PatCreatedPanel token="psn_demo" onDismiss={() => {}} />)
}

describe('PatCreatedPanel', () => {
  it('sends the reader to eyectl mcp and its documentation', () => {
    show('https://eye.example.com')
    expect(screen.getByText('eyectl mcp')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'how to set it up' })).toHaveAttribute(
      'href',
      'https://github.com/foxcool/greedy-eye/blob/main/docs/eyectl.md'
    )
  })

  it.each([
    ['http://eye.example.com', 'https://eye.example.com'],
    ['https://eye.example.com', 'https://eye.example.com'],
    ['http://localhost.example.com', 'https://localhost.example.com'],
    ['http://localhost:8080', 'http://localhost:8080'],
    ['http://127.0.0.1:8080', 'http://127.0.0.1:8080'],
  ])('gives %s as %s', (address, given) => {
    show(address)
    expect(screen.getByText(/GREEDY_EYE_BACKEND_URL/)).toHaveTextContent(
      `GREEDY_EYE_BACKEND_URL=${given} GREEDY_EYE_AUTH_TOKEN=psn_demo`
    )
  })
})
