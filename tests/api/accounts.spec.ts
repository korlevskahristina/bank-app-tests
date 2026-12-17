import { test, expect } from '../../src/fixtures';
import { expectSchema } from '../../src/utils/schema';
import { accountSchema, transactionPageSchema, errorSchema } from '../../src/api/schemas';

test.describe('Accounts API', () => {
  test('customer sees only their own accounts with balances @smoke', async ({ customer }) => {
    const res = await customer.api.accounts();

    expect(res.status()).toBe(200);
    const list = await res.json();
    expect(list.map((a: { id: string }) => a.id)).toEqual(customer.accounts);
    for (const account of list) expectSchema(account, accountSchema);
    expect(list.map((a: { balance: number }) => a.balance)).toEqual([1000, 500]);
  });

  test('get one account by id', async ({ customer }) => {
    const res = await customer.api.account(customer.accounts[0]);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ id: customer.accounts[0], type: 'checking', balance: 1000, currency: 'EUR' });
  });

  test('unknown account returns 404', async ({ customer }) => {
    const res = await customer.api.account('ACC-999999');
    expect(res.status()).toBe(404);
    expectSchema(await res.json(), errorSchema);
  });

  test('new account has an empty transaction history', async ({ customer }) => {
    const res = await customer.api.transactions(customer.accounts[0]);
    expect(res.status()).toBe(200);
    const page = await res.json();
    expectSchema(page, transactionPageSchema);
    expect(page).toMatchObject({ total: 0, items: [], limit: 20, offset: 0 });
  });
});

test.describe('Transaction history', () => {
  test('history is newest first and paginates', async ({ customer, otherCustomer }) => {
    const [from] = customer.accounts;
    for (const amount of [1, 2, 3, 4, 5]) {
      await customer.api.transfer({ fromAccount: from, toAccount: otherCustomer.accounts[0], amount, description: `t${amount}` });
    }

    const first = await (await customer.api.transactions(from, { limit: 2 })).json();
    expect(first.total).toBe(5);
    expect(first.items.map((t: { description: string }) => t.description)).toEqual(['t5', 't4']);

    const last = await (await customer.api.transactions(from, { limit: 2, offset: 4 })).json();
    expect(last.items.map((t: { description: string }) => t.description)).toEqual(['t1']);
  });

  test('each transaction shows the running balance', async ({ customer, otherCustomer }) => {
    const [from] = customer.accounts;
    await customer.api.transfer({ fromAccount: from, toAccount: otherCustomer.accounts[0], amount: 100 });
    await customer.api.transfer({ fromAccount: from, toAccount: otherCustomer.accounts[0], amount: 50.5 });

    const { items } = await (await customer.api.transactions(from)).json();
    expect(items.map((t: { amount: number; balanceAfter: number }) => [t.amount, t.balanceAfter])).toEqual([
      [-50.5, 849.5],
      [-100, 900],
    ]);
  });

  // Invalid query parameters (boundaries: limit 1..100, offset >= 0).
  const badParams: Record<string, string | number>[] = [
    { limit: 0 }, { limit: 101 }, { limit: 'ten' }, { limit: -1 }, { offset: -5 }, { offset: '1.5' },
  ];
  for (const params of badParams) {
    test(`invalid query ${JSON.stringify(params)} returns 400`, async ({ customer }) => {
      const res = await customer.api.transactions(customer.accounts[0], params);
      expect(res.status()).toBe(400);
      expectSchema(await res.json(), errorSchema);
    });
  }

  test('limit at the boundaries (1 and 100) is accepted', async ({ customer }) => {
    expect((await customer.api.transactions(customer.accounts[0], { limit: 1 })).status()).toBe(200);
    expect((await customer.api.transactions(customer.accounts[0], { limit: 100 })).status()).toBe(200);
  });
});
