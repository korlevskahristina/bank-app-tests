import { test, expect } from '../../src/fixtures';

/** Broken object-level authorisation (IDOR): can a customer reach someone else's data? */
test.describe("Access to another customer's data", () => {
  test("cannot read another customer's account", async ({ customer, otherCustomer }) => {
    const res = await customer.api.account(otherCustomer.accounts[0]);
    // 404 (not 403) so attackers can't even learn that the account exists.
    expect(res.status()).toBe(404);
    expect(await res.text()).not.toContain('balance');
  });

  test("cannot read another customer's transactions", async ({ customer, otherCustomer }) => {
    expect((await customer.api.transactions(otherCustomer.accounts[0])).status()).toBe(404);
  });

  test("cannot send money from another customer's account", async ({ customer, otherCustomer }) => {
    const res = await customer.api.transfer({ fromAccount: otherCustomer.accounts[0], toAccount: customer.accounts[0], amount: 50 });
    expect(res.status()).toBe(404);
    expect(await otherCustomer.api.balance(otherCustomer.accounts[0])).toBe(100);
    expect(await customer.api.balance(customer.accounts[0])).toBe(1000);
  });

  test('account list does not include other customers', async ({ customer, otherCustomer }) => {
    const ids = (await (await customer.api.accounts()).json()).map((a: { id: string }) => a.id);
    expect(ids).not.toContain(otherCustomer.accounts[0]);
  });
});
