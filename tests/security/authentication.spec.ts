import { test, expect } from '../../src/fixtures';

test.describe('Authentication (token checks)', () => {
  test('missing token → 401', async ({ anonymous }) => {
    const res = await anonymous.accounts();
    expect(res.status()).toBe(401);
    expect((await res.json()).error).toBe('Authentication required');
  });

  test('wrong auth scheme (Basic instead of Bearer) → 401', async ({ request }) => {
    const res = await request.get('/api/accounts', { headers: { Authorization: 'Basic YWxpY2U6QWxpY2UjMjAyNA==' } });
    expect(res.status()).toBe(401);
  });

  test('random string as token → 401', async ({ anonymous }) => {
    const res = await anonymous.as('abc.def.ghi').accounts();
    expect(res.status()).toBe(401);
  });

  test('expired token → 401 "Token expired"', async ({ request, anonymous, customer }) => {
    const { token } = await (await request.post('/api/test/token', { data: { username: customer.username, ttlSeconds: -1 } })).json();
    const res = await anonymous.as(token).accounts();
    expect(res.status()).toBe(401);
    expect((await res.json()).error).toBe('Token expired');
  });

  test('token with a forged payload (other user) is rejected', async ({ anonymous, customer, otherCustomer }) => {
    const [header, payload, signature] = customer.token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: otherCustomer.username })).toString('base64url');

    const res = await anonymous.as(`${header}.${forged}.${signature}`).accounts();

    expect(res.status()).toBe(401);
  });

  test('token with an extended expiry date is rejected', async ({ anonymous, customer }) => {
    const [header, payload, signature] = customer.token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = Buffer.from(JSON.stringify({ ...claims, exp: claims.exp + 86_400 * 365 })).toString('base64url');
    expect((await anonymous.as(`${header}.${forged}.${signature}`).accounts()).status()).toBe(401);
  });

  test('"alg: none" token (no signature) is rejected', async ({ anonymous, customer }) => {
    const claims = JSON.parse(Buffer.from(customer.token.split('.')[1], 'base64url').toString());
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    expect((await anonymous.as(`${header}.${body}.`).accounts()).status()).toBe(401);
  });

  test('every protected endpoint requires a token', async ({ request, customer }) => {
    const id = customer.accounts[0];
    const calls = [
      request.get('/api/me'),
      request.get('/api/accounts'),
      request.get(`/api/accounts/${id}`),
      request.get(`/api/accounts/${id}/transactions`),
      request.post('/api/transfers', { data: { fromAccount: id, toAccount: 'ACC-1001', amount: 1 } }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status(), res.url()).toBe(401);
    }
  });
});

test.describe('Brute force protection', () => {
  test('after 5 wrong passwords the login is rate limited (429)', async ({ anonymous, customer }) => {
    for (let i = 0; i < 5; i++) {
      expect((await anonymous.login(customer.username, `wrong-${i}`)).status()).toBe(401);
    }
    const blocked = await anonymous.login(customer.username, 'wrong-again');
    expect(blocked.status()).toBe(429);
    expect(Number(blocked.headers()['retry-after'])).toBeGreaterThan(0);

    // Even the right password is refused while blocked.
    expect((await anonymous.login(customer.username, customer.password)).status()).toBe(429);
  });

  test('a successful login resets the failed-attempt counter', async ({ anonymous, customer }) => {
    for (let i = 0; i < 4; i++) await anonymous.login(customer.username, 'wrong');
    expect((await anonymous.login(customer.username, customer.password)).status()).toBe(200);
    for (let i = 0; i < 4; i++) await anonymous.login(customer.username, 'wrong');
    expect((await anonymous.login(customer.username, customer.password)).status()).toBe(200);
  });
});
