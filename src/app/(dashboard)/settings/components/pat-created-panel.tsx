'use client'

import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'

const EYECTL_DOCS = 'https://github.com/foxcool/greedy-eye/blob/main/docs/eyectl.md'

/**
 * What eyectl will not take unless told to by GREEDY_EYE_ALLOW_HTTP: it sends a token
 * over http only to "localhost", spelled so, or to a loopback address. Another
 * *.localhost name leads to this machine too, so for it there is an address that works.
 */
function httpWarning(address: string): { useInstead?: string } | undefined {
  const [, host, port = ''] = /^http:\/\/(?:[^/?#]*@)?(\[[^\]]*\]|[^:/?#]*)(:\d+)?/i.exec(address) ?? []
  if (host === undefined || /^(localhost|127(\.\d+){3}|\[::1\])$/.test(host)) return undefined
  return /(^|\.)localhost\.?$/i.test(host) ? { useInstead: `http://localhost${port}` } : {}
}

/**
 * One-time display of a freshly minted PAT plus a ready-to-paste MCP config.
 * The plaintext token is never retrievable again, so it stays visible until the
 * user dismisses the panel.
 */
export function PatCreatedPanel({ token, onDismiss }: { token: string; onDismiss: () => void }) {
  // Empty when the app talks to the backend via a relative proxy path.
  const backendUrl =
    process.env.NEXT_PUBLIC_API_URL || (typeof window !== 'undefined' ? window.location.origin : '')
  const warning = httpWarning(backendUrl)
  const snippet = `GREEDY_EYE_BACKEND_URL=${backendUrl}\nGREEDY_EYE_AUTH_TOKEN=${token}`

  return (
    <div className="rounded-lg border border-green-500/50 bg-green-500/10 p-4 space-y-4">
      <div>
        <p className="text-sm font-medium text-foreground">Token created</p>
        <p className="text-sm text-muted-foreground">
          Copy it now — it won&apos;t be shown again.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <code className="flex-1 overflow-x-auto rounded-md bg-background border border-border px-3 py-2 text-sm font-mono">
          {token}
        </code>
        <CopyButton value={token} />
      </div>

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">
          For an AI assistant, have it start <code className="font-mono">eyectl mcp</code> with these variables.
          eyectl comes with every backend release:{' '}
          <a href={EYECTL_DOCS} target="_blank" rel="noopener noreferrer" className="underline hover:text-foreground">
            how to set it up
          </a>
          .
        </p>
        <div className="flex items-start gap-2">
          <pre className="flex-1 overflow-x-auto rounded-md bg-background border border-border px-3 py-2 text-xs font-mono whitespace-pre">
            {snippet}
          </pre>
          <CopyButton value={snippet} label="Copy env" />
        </div>
        {warning && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {warning.useInstead ? (
              <>
                eyectl may refuse this name over http. On this machine, give{' '}
                <code className="font-mono">{warning.useInstead}</code> instead.
              </>
            ) : (
              <>
                Over http the token travels in clear text, and eyectl may refuse to send it. On your own private
                network or over a VPN, also set <code className="font-mono">GREEDY_EYE_ALLOW_HTTP=true</code>;
                otherwise use https.
              </>
            )}
          </p>
        )}
      </div>

      <Button type="button" size="sm" onClick={onDismiss}>
        Done
      </Button>
    </div>
  )
}
