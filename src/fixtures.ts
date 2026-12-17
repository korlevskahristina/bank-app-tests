import { test as base, expect, type APIRequestContext } from '@playwright/test';
import { BankClient } from './api/BankClient';

export interface Customer {
  username: string;
  password: string;
  /** Account ids, in the order they were requested. */
  accounts: string[];
  token: string;
  api: BankClient;
}

/**
 * Creates a brand-new customer through the test-data API, so every test has
 * its own accounts and balances and tests can run in parallel safely.
 */
export async function createCustomer(
  request: APIRequestContext,
  accounts: { type: 'checking' | 'savings'; balance: number }[] = [{ type: 'checking', balance: 1000 }],
  name = 'Test Customer',
): Promise<Customer> {
  const res = await request.post('/api/test/users', { data: { name, accounts } });
  expect(res.status(), 'test-data API (is TEST_API=1 set?)').toBe(201);
  const user = await res.json();
  const login = await request.post('/api/login', { data: { username: user.username, password: user.password } });
  const { token } = await login.json();
  return { ...user, token, api: new BankClient(request, token) };
}

export const test = base.extend<{
  anonymous: BankClient;
  /** Customer with a checking (1000) and a savings (500) account. */
  customer: Customer;
  /** A second, unrelated customer (to receive money / to test access to others' data). */
  otherCustomer: Customer;
}>({
  anonymous: async ({ request }, use) => use(new BankClient(request)),
  customer: async ({ request }, use) =>
    use(await createCustomer(request, [{ type: 'checking', balance: 1000 }, { type: 'savings', balance: 500 }], 'Ana Tester')),
  otherCustomer: async ({ request }, use) => use(await createCustomer(request, [{ type: 'checking', balance: 100 }], 'Other Person')),
});

export { expect };
