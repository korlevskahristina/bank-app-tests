# Demo Bank: API, E2E and Security Tests

[![Tests](https://github.com/korlevskahristina/bank-app-tests/actions/workflows/tests.yml/badge.svg)](https://github.com/korlevskahristina/bank-app-tests/actions/workflows/tests.yml)

A small banking app (`app/`) built as a system under test, with a full test suite for it: balances, money transfers,
transaction history, and a set of **security and negative tests**.

**91 tests** (34 API + 36 security + 21 E2E) · Playwright · TypeScript · axe-core · GitHub Actions

The app is part of the repository and Playwright starts it automatically, so the tests never depend on an outside website
and give the same result every run.

## What is tested

**Business logic (API)**

| Area | Scenarios |
|------|-----------|
| Accounts | own accounts and balances, account by id, unknown account |
| Transfers | to another customer, between own accounts, money arrives on the other side, insufficient funds (nothing changes), whole balance |
| Amount boundaries | 0, -1, 0.001, **0.01** (min), **10 000** (max), 10 000.01; floating point (0.1 + 0.2 = 0.3) |
| Validation | invalid account number, unknown recipient, same account, description too long |
| History | both sides recorded, newest first, running balance, pagination, invalid query parameters |
| Concurrency | 10 transfers sent at the same time cannot overdraw the account |

**Security**

| Area | Scenarios |
|------|-----------|
| Authentication | missing token, wrong scheme, invalid token, **expired token**, forged payload (other user), extended expiry, `alg: none` token, every endpoint protected |
| Authorisation (IDOR) | cannot read another customer's account or transactions, cannot send money from their account |
| Brute force | **rate limit** after 5 wrong passwords (`429` + `Retry-After`), counter resets after success |
| Input | SQL/NoSQL-injection-style input, wrong data types, empty body, missing fields, broken JSON (no stack trace), wrong Content-Type, oversized body, path traversal, unsupported method |
| Headers | `Cache-Control: no-store`, `X-Content-Type-Options`, `Content-Security-Policy` |

**Website (E2E)**

| Area | Scenarios |
|------|-----------|
| Login | log in and see balances, wrong password, empty form (no server call), logout survives reload |
| Transfers | **transfer → updated balance → history row**, insufficient funds, validation messages, comma as decimal separator, switch history account |
| Security in the browser | **XSS**: HTML in a description is shown as text and not run; expired session goes back to login; password field cleared |
| Accessibility | no WCAG A/AA violations (axe-core), whole transfer with the keyboard only |

## Bug found while testing

Running the suite in CI mode showed one flaky E2E test. The cause was a real race condition: the **Send** button worked
before the accounts had loaded, which sent a transfer with no "from" account. The app now disables the button until the
accounts are loaded, and a regression test (`Send button is disabled until the accounts are loaded`) slows the network
down on purpose to prove it.

## How it's built

```
app/
  server.js        Demo Bank: Node.js HTTP server + JSON API (no dependencies, data in memory)
  public/          the web page (HTML, CSS, vanilla JS)
src/
  api/             BankClient + JSON schemas
  pages/           BankPage (Page Object)
  fixtures.ts      creates a fresh customer with its own accounts for every test
tests/
  api/             business logic
  security/        security and negative tests
  e2e/             browser tests
```

- **Isolated test data:** a test-only API (`/api/test/*`, only on with `TEST_API=1`) creates a new customer for every test,
  so tests never share balances and can run in parallel.
- **Checks on both sides:** a transfer test checks the sender, the receiver and the history.
- **Mutation check:** removing the app's ownership check makes the authorisation tests fail, so they really guard it.

### API overview

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/login` | `{ username, password }` → `{ token, expiresIn, name }` |
| GET | `/api/accounts` | your accounts |
| GET | `/api/accounts/{id}` | one account (404 if it isn't yours) |
| GET | `/api/accounts/{id}/transactions?limit=&offset=` | history, newest first |
| POST | `/api/transfers` | `{ fromAccount, toAccount, amount, description }` |

Demo logins: `alice` / `Alice#2024`, `bob` / `Bob#2024`.

## Run it

Needs Node.js 20 or newer.

```bash
npm ci
npx playwright install chromium
npm test                # starts the app and runs everything
npm run test:security   # only security tests
npm start               # just run the app: http://localhost:3210
```

## CI

[GitHub Actions](.github/workflows/tests.yml) runs on every push and pull request: install → type check → API tests →
security tests → E2E tests. Each group gets its own HTML report, and traces, screenshots and videos of failed tests are uploaded.
