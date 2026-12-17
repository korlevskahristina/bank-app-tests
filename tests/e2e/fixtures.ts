import { test as base, expect } from '../../src/fixtures';
import { BankPage } from '../../src/pages/BankPage';

export const test = base.extend<{ bank: BankPage }>({
  bank: async ({ page }, use) => use(new BankPage(page)),
});

export { expect };
export { createCustomer } from '../../src/fixtures';
