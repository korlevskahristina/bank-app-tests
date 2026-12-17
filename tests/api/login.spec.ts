import { test, expect } from '../../src/fixtures';
import { expectSchema } from '../../src/utils/schema';
import { errorSchema } from '../../src/api/schemas';

test.describe('Login API', () => {
  test('valid login returns a token @smoke', async ({ anonymous, customer }) => {
    const res = await anonymous.login(customer.username, customer.password);

    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.token.split('.')).toHaveLength(3);
    expect(body.expiresIn).toBe(900);
    expect(body).not.toHaveProperty('password');
  });

  test('wrong password returns 401', async ({ anonymous, customer }) => {
    const res = await anonymous.login(customer.username, 'wrong');
    expect(res.status()).toBe(401);
    expectSchema(await res.json(), errorSchema);
  });

  test('unknown user gets the same message as a wrong password', async ({ anonymous, customer }) => {
    const unknown = await (await anonymous.login('nobody_here', 'x')).json();
    const wrongPw = await (await anonymous.login(customer.username, 'x')).json();
    expect(unknown.error).toBe(wrongPw.error);
  });

  test('password is case sensitive', async ({ anonymous, customer }) => {
    const res = await anonymous.login(customer.username, customer.password.toUpperCase());
    expect(res.status()).toBe(401);
  });
});
