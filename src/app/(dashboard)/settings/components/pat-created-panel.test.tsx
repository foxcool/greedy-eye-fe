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

  // The cases of eyectl's own rule for a token over http: internal/eyectl/config.
  it.each([
    ['https://eye.example.com', 'none'],
    ['http://localhost:8080', 'none'],
    ['http://localhost', 'none'],
    ['http://127.0.0.1:8080', 'none'],
    ['http://127.8.9.10', 'none'],
    ['http://[::1]:8080', 'none'],
    ['http://eye.example.com', 'clear text'],
    ['HTTP://eye.example.com', 'clear text'],
    ['http://localhost.example.com:8080', 'clear text'],
    ['http://127.0.0.1.example.com', 'clear text'],
    ['http://localhost@eye.example.com', 'clear text'],
    ['http://192.0.2.1:8080', 'clear text'],
    ['http://0.0.0.0:8080', 'clear text'],
    ['http://[2001:db8::1]:8080', 'clear text'],
    ['http://greedy-eye:8080', 'clear text'],
    ['http://eye.localhost:8080', 'http://localhost:8080'],
    ['http://eye.localhost', 'http://localhost'],
    ['http://eye.localhost.:8080', 'http://localhost:8080'],
    ['http://localhost.:8080', 'http://localhost:8080'],
  ])('gives %s as it is and warns: %s', (address, warning) => {
    show(address)
    expect(screen.getByText(/GREEDY_EYE_BACKEND_URL/)).toHaveTextContent(
      `GREEDY_EYE_BACKEND_URL=${address} GREEDY_EYE_AUTH_TOKEN=psn_demo`
    )
    expect(screen.queryAllByText(/in clear text/)).toHaveLength(warning === 'clear text' ? 1 : 0)
    // Named in the warning only: the snippet above must not turn it on by itself.
    expect(screen.queryAllByText('GREEDY_EYE_ALLOW_HTTP=true')).toHaveLength(warning === 'clear text' ? 1 : 0)
    const instead = screen.queryByText(/On this machine, give/)
    if (warning.startsWith('http')) expect(instead!.querySelector('code')).toHaveTextContent(new RegExp(`^${warning}$`))
    else expect(instead).toBeNull()
  })
})
