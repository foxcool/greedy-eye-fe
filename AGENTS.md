# Greedy Eye Frontend — Claude Context

## Current State (2026-06)

**Status**: Backend integrated. Auth via psina (forwardAuth). Connect-RPC API layer.

### What's Implemented
- Dashboard (`/`): configurable widget grid. Widget INSTANCES (type + params +
  order + size) persisted per user through `SettingsService` under the key
  `dashboard.v1`; localStorage in demo mode. Registry in
  `lib/config/dashboard-widgets.ts` (definitions) and
  `components/dashboard/widget-registry.tsx` (components). Real widgets:
  portfolio-value, heatmap, top-holdings, runway (per owner, no parameters),
  interest-rates (GetMacroRates), payouts. The other macro widgets (markets, crypto,
  news) are mock-backed and offered in demo mode only
- Portfolios: `/portfolios` aggregate overview + list; `/portfolios/[id]` with
  Overview / Holdings / Settings tabs, scoped via PortfolioScopeProvider
- Access to a portfolio: its owner lets others view or edit it by a one-time code
  (`components/access/`, `lib/api/access-api.ts`). Two personal marks say where a
  portfolio counts: in my total, in my runway. The server decides the set; readers
  take it from `marks` through `lib/portfolios/access.ts` and never from
  `excludedFromTotals`, which is the fallback for a backend without marks (v0.37.0)
- The query cache belongs to one person: `lib/config/session-cache.ts` clears it on
  sign-in, sign-out and expiry, also when they happen in another tab
  (`lib/auth/auth-context.tsx`), and drops every figure over a portfolio that is no
  longer open to the reader
- Budget of a portfolio: two fields of it, written by SetBudget from its Settings tab
  (owner and editor). `components/portfolio/budget-bar.tsx` shows the month (UTC) on
  the portfolio page and on Cash flow with one portfolio chosen. A guide, not a limit:
  no alarm, no "ahead of plan", and no zero while something is not known. The rules
  live in `lib/budget.ts`. The runway tile shows a second number, if budgets are kept,
  only when the server sends it
- Target allocations: per-asset target % persisted in an AutomationService rule
  (rule_type `target_allocation`, configuration.targets keyed by asset UUID);
  edited in the portfolio Settings tab; drives Target-vs-Current display
- Rules (`/rules`): lists the user's rules + Actions tab (manual buy/sell derived
  from current-vs-target deviations)
- Prices (`/prices`): asset price table + history chart (ListPriceHistory)
- Cash flow (`/cashflow`): income by month with gross, tax and net (GetIncomeReport),
  spending by month (GetSpendingReport) and the runway tile. Each sum says what it
  leaves out. The rules live in `lib/cashflow/view.ts`
- Possible swaps: how much of the spending may be swaps across chains that came back
  (`possible_swaps`), one line beside the spending and beside the burn of the runway
  tile. A guess: no sum is changed by it. The list on `/cashflow#possible-swaps`
  (ListSwapCandidates) confirms a pair (ConfirmSwap) or records it as spending under a
  category (ClassifyOutflows), each through a plan, dry run first. ClassifyOutflows
  overwrites an earlier answer silently, so the list is asked again right before it
  (`useRecordSpending`). It covers the reader's own accounts only, so it is hidden with
  somebody else's portfolio chosen. Nothing is shown when there is none, and in the
  demo. The rules live in `lib/cashflow/swaps.ts`
- Yields (`/yields`, widget `yields`): what DeFi pools, OFZ, corporate bonds, RUONIA
  and US Treasuries pay (GetYieldRates) and open pool events (GetYieldAlerts). An
  observation, not advice: never ordered by rate, one section per currency, and
  what is not known is said in words. The rules live in `lib/yields/view.ts`. Two tabs:
  Market lists it all; For my assets (and the widget) lays the pools beside the coins of
  the BALANCE heatmap, matched by the asset id the backend gives and never by ticker
  (`lib/yields/mine.ts`). "Idle" is only money that is liquid in a coin known to pay
  nothing; a backend up to 0.39.0 does not match, and the tab says so
- Upcoming payouts (widget `payouts`, no page): dividends and coupons held papers are to
  pay, by date (GetUpcomingPayouts), for one portfolio or the reader's total. A plan, not
  income and not advice: totals are per currency and only of known amounts, a bond offer
  is not a payout, and what is not known is said in words. The rules live in
  `lib/payouts/view.ts`
- Settings (`/settings`): psina PAT management (for MCP/external apps) + Accounts
  (Accounts moved here; `/accounts` redirects to `/settings`)
- Live CoinGecko prices (60s polling) with mock fallback
- Backend mode: holdings/accounts/assets from backend API, value from CalculatePortfolioValue
- Auth: login/register pages, auth-context, protected routes, auto-refresh on 401
- Sidebar nav: Dashboard, Portfolios, Cash flow, Rules, Prices, Assets, Settings

## Technology Stack

- **Framework**: Next.js 16 (App Router), TypeScript
- **Styling**: Tailwind CSS + shadcn/ui (zinc theme)
- **State**: TanStack Query v5 (server), React state (local)
- **API**: Connect-RPC via fetch (POST to `/eye.v1.*` endpoints)
- **Auth**: psina service via Traefik forwardAuth (X-User-Id header)

## Dev Workflow

**Canonical local dev is `make up` (Docker + `deploy/compose.yaml`), not `npm run dev`.**
The two modes differ in *auth*, which matters when debugging sessions:

```bash
# Docker (canonical) — real psina auth via Traefik forwardAuth, cookie+JWT
# refresh flow. Mock is disabled (compose sets NEXT_PUBLIC_MOCK_USER_ID="").
make up                # deploy/compose.yaml on the shared `proxy` network
# → https://${EYE_DOMAIN}/app

# Bare npm — mock user: .env.local sets NEXT_PUBLIC_MOCK_USER_ID, so checkAuth
# short-circuits and the client injects X-User-Id. Verify/Refresh never run —
# do NOT use this to reproduce auth/session bugs.
npm run dev           # → http://localhost:3000
```

Checks run inside the dev container (its `node_modules`), not on the host:

```bash
make lint             # ESLint
make typecheck        # tsc --noEmit
make test             # vitest: unit, component and route smoke tests
make test-e2e         # Playwright (e2e/): demo and backend mode, no backend runs;
                      # own image (Playwright's), RPCs faked in e2e/fixtures.ts
make screenshots      # Landing-page screenshots from demo mode -> screenshots/
                      # (e2e/screenshots.spec.ts; not part of test-e2e)
make check            # typecheck + lint + test + build — run before committing
```

Note: `make up` runs `npm run dev` (Turbopack) with on-demand compilation, so
requests serialize on first load — concurrency/timing races that need a burst
of parallel requests (e.g. the refresh-rotation race) may only surface on the
prebuilt prod image, not locally.

See [docs/development.md](docs/development.md) for the full multi-service stack.

## Key Files

```
src/
├── app/
│   ├── (dashboard)/
│   │   ├── layout.tsx          # Header + Sidebar (NAV_LINKS)
│   │   ├── page.tsx            # Configurable dashboard
│   │   ├── portfolios/         # aggregate + list; [id] Overview/Holdings/Settings
│   │   │   └── [id]/components/ # holdings-manager, portfolio-settings, target-allocation-editor
│   │   ├── rules/              # /rules page
│   │   ├── prices/             # /prices page
│   │   ├── cashflow/           # /cashflow page
│   │   ├── yields/             # /yields page
│   │   ├── settings/           # PAT management + Accounts
│   │   ├── accounts/           # redirects to /settings
│   │   └── assets/
│   ├── login/ register/        # Auth pages
│   └── providers.tsx           # QueryClient + ThemeProvider
├── components/
│   ├── portfolio/              # Summary card, holdings table, allocation bars/chart/targets
│   ├── dashboard/              # Widget grid, frame, edit mode, registry
│   ├── macro/                  # Mock-backed widgets (demo only)
│   ├── access/                 # People, codes, marks, what a guest sees
│   ├── rules/                  # Rules view + portfolio actions
│   ├── cashflow/               # Cash flow page
│   ├── yields/                 # Yields page, parts shared with its widget
│   └── prices/                 # Price table + history chart
├── hooks/
│   ├── use-portfolio.ts        # Dashboard/portfolio data (backend/coingecko/mock); targets from rule when scoped
│   ├── use-portfolios.ts       # Portfolio CRUD hooks (the reader's own)
│   ├── use-portfolio-access.ts # Own and shared portfolios, marks, people, codes
│   ├── use-rules.ts            # Rules + target-allocation save/delete
│   ├── use-pats.ts             # psina PAT management
│   ├── use-price-history.ts    # Price history for /prices
│   ├── use-burn.ts             # Observed monthly burn, own or of one portfolio
│   ├── use-budget.ts           # Budget of a portfolio: this month's spending, set and remove
│   ├── use-runway.ts           # Runway (AnalyticsService.GetRunway / demo data)
│   ├── use-macro.ts            # Macro snapshot (mock)
│   ├── use-dashboard-config.ts # Dashboard layout (SettingsService / localStorage)
│   ├── use-cashflow.ts         # Income and spending reports (backend / demo data), possible swaps
│   ├── use-yields.ts           # Yield rates and pool events (backend / demo data)
│   ├── use-payouts.ts          # Upcoming dividends and coupons (backend / demo data)
│   ├── use-holdings.ts  use-accounts.ts  use-assets.ts  use-prices.ts
└── lib/
    ├── api/
    │   ├── client.ts           # ApiClient (relative URLs, 401→refresh→retry)
    │   ├── portfolio-api.ts    # PortfolioService Connect-RPC calls
    │   ├── automation-api.ts   # AutomationService (rules) + target helpers
    │   ├── assets-api.ts       # MarketDataService (assets, prices, history)
    │   ├── adapters.ts         # Backend → RawHolding conversion
    │   └── backend-types.ts    # TypeScript types for backend responses
    ├── auth/
    │   ├── api.ts              # login/logout/checkAuth/refreshSession
    │   ├── pat-api.ts          # psina PAT create/list/revoke (cookie session)
    │   └── auth-context.tsx    # useAuth() hook
    ├── portfolio-scope.tsx     # PortfolioScopeProvider — scopes usePortfolio by id
    ├── config/                 # dashboard-widgets, query-client
    └── mocks/                  # Fallback mock data + CoinGecko fetcher + macro
```

## Environment Variables

```bash
# .env.local (local dev — NOT used by Docker)
NEXT_PUBLIC_API_URL=http://localhost:8080    # direct backend
NEXT_PUBLIC_USE_BACKEND=true
NEXT_PUBLIC_USE_LIVE_PRICES=true
NEXT_PUBLIC_MOCK_USER_ID=dev-user-local     # injects X-User-Id for direct access
```

Docker gets env from `deploy/compose.yaml` (empty API_URL = relative URLs via Traefik).

## Auth Flow

```
Browser → Traefik → psina /verify (forwardAuth)
                         ↓ 200 + X-User-Id header
                    → eye-fe (Next.js)
                    → eye (backend)
```
- Local dev with `NEXT_PUBLIC_MOCK_USER_ID`: injects header directly, no psina needed
- Token TTL: 15min. client.ts auto-calls `/auth.v1.AuthService/Refresh` on 401; only a refused refresh ends the session

## Data Flow (use-portfolio.ts)

1. `USE_BACKEND=true` → listHoldings + listAccounts + listAssetsByIds (scoped by
   portfolioId via PortfolioScopeProvider when on a detail page; aggregate
   otherwise) → CoinGecko prices → calculatePortfolio(). When scoped, also
   listRules({portfolioId}) → target_allocation targets feed Target-vs-Current
   (keyed by backend asset UUID, matching holdings)
2. `USE_LIVE_PRICES=true` → mock holdings + CoinGecko prices
3. fallback → mock holdings + mock prices

Unscoped, the total is one CalculatePortfolioValue with no portfolio named and the
prices are one BALANCE heatmap grouped by portfolio: the server says what is in the
total, positions in no portfolio included, and shares are of that number. Cash flow
asks for one GetIncomeReport the same way. A backend up to 0.38 refuses a request
that names no portfolio (InvalidArgument); only then are the marked portfolios asked
one by one and added up (`nullIfOnlyByPortfolio`). Any other failure is shown.

## PAT / MCP auth (settings)

psina personal access tokens (`psn_…`) let external apps (e.g. `eyectl mcp`)
authenticate. Managed at `/settings` via `lib/auth/pat-api.ts` (relative POST to
`/auth.v1.AuthService/*`, cookie session). psina accepts the session cookie for
PAT-management RPCs (no Authorization header from the browser).

## Add shadcn Component

```bash
npx shadcn@latest add [component-name]
```
