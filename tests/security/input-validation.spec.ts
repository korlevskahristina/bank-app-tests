import { test, expect } from '../../src/fixtures';
import { expectSchema } from '../../src/utils/schema';
import { errorSchema } from '../../src/api/schemas';

test.describe('Malicious and unexpected input', () => {
  const injections = ["' OR '1'='1", "admin'--", '"; DROP TABLE users; --', '{"$ne": null}'];
  for (const payload of injections) {
    test(`SQL/NoSQL-injection-style login is refused: ${payload}`, async ({ anonymous }) => {
      const res = await anonymous.login(payload, payload);
      expect(res.status()).toBe(401);
      expect(await res.json()).not.toHaveProperty('token');
    });
  }

  test('login with an object instead of a string (NoSQL injection) → 400', async ({ anonymous }) => {
    const res = await anonymous.login({ $ne: null }, { $ne: null });
    expect(res.status()).toBe(400);
  });

  test('injection text in a description is stored as plain text', async ({ customer }) => {
    const description = "'); DELETE FROM transactions; --";
    await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: customer.accounts[1], amount: 1, description });
    const { items } = await (await customer.api.transactions(customer.accounts[0])).json();
    expect(items[0].description).toBe(description);
  });

  // Wrong data types for the amount: none may be accepted.
  const badAmounts: unknown[] = ['100', null, true, [], {}, 'NaN', '1e3'];
  for (const amount of badAmounts) {
    test(`amount of wrong type ${JSON.stringify(amount)} → 400`, async ({ customer }) => {
      const res = await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: customer.accounts[1], amount });
      expect(res.status()).toBe(400);
      expect((await res.json()).details).toHaveProperty('amount');
      expect(await customer.api.balance(customer.accounts[0])).toBe(1000);
    });
  }

  test('missing mandatory fields are all reported', async ({ customer }) => {
    const res = await customer.api.transfer({});
    expect(res.status()).toBe(400);
    expect(Object.keys((await res.json()).details).sort()).toEqual(['amount', 'fromAccount', 'toAccount']);
  });

  test('empty request body → 400', async ({ request, customer }) => {
    const res = await request.post('/api/transfers', {
      headers: { Authorization: `Bearer ${customer.token}`, 'Content-Type': 'application/json' },
      data: '',
    });
    expect(res.status()).toBe(400);
    expectSchema(await res.json(), errorSchema);
  });

  test('broken JSON → 400 without a stack trace', async ({ request, customer }) => {
    const res = await request.post('/api/transfers', {
      headers: { Authorization: `Bearer ${customer.token}`, 'Content-Type': 'application/json' },
      data: '{"amount": 10,',
    });
    expect(res.status()).toBe(400);
    expect(await res.text()).not.toMatch(/at .*\.js:\d+/); // no file paths / stack trace
  });

  test('wrong Content-Type → 415', async ({ request, customer }) => {
    const res = await request.post('/api/transfers', {
      headers: { Authorization: `Bearer ${customer.token}`, 'Content-Type': 'text/plain' },
      data: 'amount=10',
    });
    expect(res.status()).toBe(415);
  });

  test('very large body → 413', async ({ customer }) => {
    const res = await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: customer.accounts[1], amount: 1, description: 'x'.repeat(20_000) });
    expect(res.status()).toBe(413);
  });

  test('path traversal in the URL does not expose server files', async ({ request }) => {
    const res = await request.get('/..%2f..%2fapp/server.js');
    expect(res.status()).toBe(404);
    expect(await res.text()).not.toContain('createServer');
  });

  test('unsupported method → 405', async ({ request, customer }) => {
    const res = await request.delete(`/api/accounts/${customer.accounts[0]}`, { headers: { Authorization: `Bearer ${customer.token}` } });
    expect(res.status()).toBe(405);
  });
});

test.describe('Security headers', () => {
  test('API responses are not cached and not MIME-sniffed', async ({ customer }) => {
    const headers = (await customer.api.accounts()).headers();
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['x-content-type-options']).toBe('nosniff');
  });

  test('web page sends a Content-Security-Policy', async ({ request }) => {
    const headers = (await request.get('/')).headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
  });
});
