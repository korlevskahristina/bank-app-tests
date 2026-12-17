import { test, expect, createCustomer } from '../../src/fixtures';
import { expectSchema } from '../../src/utils/schema';
import { transferSchema } from '../../src/api/schemas';

test.describe('Transfers', () => {
  test('transfer money to another customer @smoke', async ({ customer, otherCustomer }) => {
    const [from] = customer.accounts;
    const [to] = otherCustomer.accounts;

    const res = await customer.api.transfer({ fromAccount: from, toAccount: to, amount: 250.75, description: 'Rent' });

    expect(res.status()).toBe(201);
    const tx = await res.json();
    expectSchema(tx, transferSchema);
    expect(tx).toMatchObject({ fromAccount: from, toAccount: to, amount: 250.75, balanceAfter: 749.25 });

    // Money left one account and arrived in the other: nothing lost, nothing created.
    expect(await customer.api.balance(from)).toBe(749.25);
    expect(await otherCustomer.api.balance(to)).toBe(350.75);
  });

  test('transfer between own accounts', async ({ customer }) => {
    const [checking, savings] = customer.accounts;
    await customer.api.transfer({ fromAccount: checking, toAccount: savings, amount: 100 });
    expect(await customer.api.balance(checking)).toBe(900);
    expect(await customer.api.balance(savings)).toBe(600);
  });

  test('both sides of a transfer appear in the history', async ({ customer, otherCustomer }) => {
    const tx = await (await customer.api.transfer({
      fromAccount: customer.accounts[0], toAccount: otherCustomer.accounts[0], amount: 10, description: 'Lunch',
    })).json();

    const sent = (await (await customer.api.transactions(customer.accounts[0])).json()).items[0];
    const received = (await (await otherCustomer.api.transactions(otherCustomer.accounts[0])).json()).items[0];
    expect(sent).toMatchObject({ id: tx.id, type: 'debit', amount: -10, counterparty: otherCustomer.accounts[0], description: 'Lunch' });
    expect(received).toMatchObject({ id: tx.id, type: 'credit', amount: 10, counterparty: customer.accounts[0] });
  });

  test('insufficient funds is rejected and nothing changes', async ({ customer, otherCustomer }) => {
    const res = await customer.api.transfer({ fromAccount: customer.accounts[1], toAccount: otherCustomer.accounts[0], amount: 500.01 });

    expect(res.status()).toBe(422);
    expect((await res.json()).error).toBe('Insufficient funds');
    expect(await customer.api.balance(customer.accounts[1])).toBe(500);
    expect(await otherCustomer.api.balance(otherCustomer.accounts[0])).toBe(100);
  });

  test('the whole balance can be transferred (balance becomes 0)', async ({ customer, otherCustomer }) => {
    const res = await customer.api.transfer({ fromAccount: customer.accounts[1], toAccount: otherCustomer.accounts[0], amount: 500 });
    expect(res.status()).toBe(201);
    expect(await customer.api.balance(customer.accounts[1])).toBe(0);
  });

  // Boundary value analysis for the amount (valid: 0.01 .. 10000, two decimals).
  const amounts = [
    { amount: 0, status: 400 },
    { amount: -1, status: 400 },
    { amount: 0.001, status: 400 },
    { amount: 0.01, status: 201 },
    { amount: 10_000, status: 201 },
    { amount: 10_000.01, status: 400 },
  ];
  for (const { amount, status } of amounts) {
    test(`amount ${amount} → ${status}`, async ({ request, otherCustomer }) => {
      const rich = await createCustomer(request, [{ type: 'checking', balance: 20_000 }]);
      const res = await rich.api.transfer({ fromAccount: rich.accounts[0], toAccount: otherCustomer.accounts[0], amount });
      expect(res.status()).toBe(status);
    });
  }

  test('floating point: 0.1 + 0.2 is exactly 0.3', async ({ customer }) => {
    const [checking, savings] = customer.accounts;
    await customer.api.transfer({ fromAccount: checking, toAccount: savings, amount: 0.1 });
    await customer.api.transfer({ fromAccount: checking, toAccount: savings, amount: 0.2 });
    expect(await customer.api.balance(savings)).toBe(500.3);
    expect(await customer.api.balance(checking)).toBe(999.7);
  });

  test('invalid recipient account number is rejected', async ({ customer }) => {
    const res = await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: '12345', amount: 1 });
    expect(res.status()).toBe(400);
    expect((await res.json()).details).toHaveProperty('toAccount');
  });

  test('recipient account that does not exist returns 404', async ({ customer }) => {
    const res = await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: 'ACC-999999', amount: 1 });
    expect(res.status()).toBe(404);
    expect(await customer.api.balance(customer.accounts[0])).toBe(1000);
  });

  test('transfer to the same account is rejected', async ({ customer }) => {
    const res = await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: customer.accounts[0], amount: 1 });
    expect(res.status()).toBe(400);
  });

  test('description longer than 140 characters is rejected', async ({ customer }) => {
    const res = await customer.api.transfer({
      fromAccount: customer.accounts[0], toAccount: customer.accounts[1], amount: 1, description: 'x'.repeat(141),
    });
    expect(res.status()).toBe(400);
  });

  test('parallel transfers cannot overdraw the account', async ({ customer, otherCustomer }) => {
    // 10 transfers of 150 at the same time from an account with 1000: only 6 may succeed.
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: otherCustomer.accounts[0], amount: 150 }),
      ),
    );
    const statuses = results.map((r) => r.status());
    expect(statuses.filter((s) => s === 201)).toHaveLength(6);
    expect(statuses.filter((s) => s === 422)).toHaveLength(4);
    expect(await customer.api.balance(customer.accounts[0])).toBe(100);
  });
});
