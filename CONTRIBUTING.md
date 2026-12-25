# Contributing to Greedy Eye Frontend

Everything you need is in this repository: no account, key or running backend is required.

## Pick a task

Take an open [issue](https://github.com/foxcool/greedy-eye-fe/issues). [`good first issue`](https://github.com/foxcool/greedy-eye-fe/labels/good%20first%20issue) needs little context; [`help wanted`](https://github.com/foxcool/greedy-eye-fe/labels/help%20wanted) is larger. First check that nobody else has taken it: no assignee, no comment saying so, no open pull request. Then comment on the issue to say you are taking it, and we will assign it to you. A claim with no pull request after 7 days is free again. For an idea without an issue, open one first.

## Make the change

1. Fork the repository and create a branch from `main`: `feature/...` or `bugfix/...`.
2. Read [AGENTS.md](AGENTS.md): how the app works, for people and coding agents. [docs/development.md](docs/development.md) covers setup, [docs/architecture.md](docs/architecture.md) the design.
3. Solve one issue per pull request. Mention other problems you find in the description instead of fixing them.
4. Add a test that fails without your change, when the change affects behaviour.

To see the app without a backend, start it on demo data and open <http://localhost:3000/app>:

```bash
npm ci
NEXT_PUBLIC_USE_BACKEND=false NEXT_PUBLIC_MOCK_USER_ID=demo-user npm run dev
```

Use invented data only. Never commit keys, real wallet addresses, balances or other personal data, including in tests and screenshots.

## Check it

You need Node.js 22, the version CI uses. Some tests fail on Node.js 26.

```bash
npm ci
npm run check                     # types, lint, tests and build
npx playwright install chromium   # once, for the browser tests
npx playwright test               # when you changed a page
```

With Docker, `make check` and `make test-e2e` do the same without Node.js on your machine. `make check` needs a network that you create once: `docker network create proxy`.

If you cannot run something, say so in the pull request. CI runs `npm run check`, but not the browser tests.

## Open a pull request

Open it as a draft, and mark it ready when CI is green. In the description, write:

- `Closes #N`, and screenshots if the look changed;
- **How verified**: the commands you ran and their results, and what you did not run and why;
- **Found debt**: problems you noticed and left alone.

Code written with an AI agent is welcome if you say so and have read and understood all of it yourself.

Commits on `main` are signed. Sign yours if you have a key; if not, the maintainer decides how to sign them when merging.

## Report a vulnerability

Do not open an issue. Use [private vulnerability reporting](https://github.com/foxcool/greedy-eye-fe/security/advisories/new).
