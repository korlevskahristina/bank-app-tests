import { test, expect } from './fixtures';

test.describe('Login', () => {
  test.beforeEach(async ({ bank }) => {
    await bank.goto();
  });

  test('customer logs in and sees their accounts @smoke', async ({ bank, customer }) => {
    await bank.login(customer.username, customer.password);

    await expect(bank.welcome).toHaveText('Hello, Ana Tester');
    await expect(bank.balanceOf(customer.accounts[0])).toHaveText('€1,000.00');
    await expect(bank.balanceOf(customer.accounts[1])).toHaveText('€500.00');
  });

  test('Send button is disabled until the accounts are loaded', async ({ page, bank, customer }) => {
    // Slow down the accounts request to make the loading moment visible.
    await page.route('**/api/accounts', async (route) => {
      await new Promise((r) => setTimeout(r, 1_000));
      await route.continue();
    });
    await bank.login(customer.username, customer.password);
    await expect(bank.transferButton).toBeDisabled();
    await expect(bank.transferButton).toBeEnabled();
  });

  test('wrong password shows an error', async ({ bank, customer }) => {
    await bank.login(customer.username, 'wrong');
    await expect(bank.loginError).toHaveText('Invalid username or password');
    await expect(bank.accounts).toBeHidden();
  });

  test('empty form shows a message without calling the server', async ({ page, bank }) => {
    let called = false;
    page.on('request', (r) => { if (r.url().includes('/api/login')) called = true; });
    await bank.loginButton.click();
    await expect(bank.loginError).toHaveText('Please enter your username and password.');
    expect(called).toBe(false);
  });

  test('log out returns to the login form and forgets the session', async ({ page, bank, customer }) => {
    await bank.login(customer.username, customer.password);
    await bank.logoutButton.click();

    await expect(bank.loginButton).toBeVisible();
    await page.reload();
    await expect(bank.loginButton).toBeVisible(); // still logged out after reload
  });
});

test.describe('Transfers', () => {
  test.beforeEach(async ({ bank, customer }) => {
    await bank.goto();
    await bank.login(customer.username, customer.password);
    await expect(bank.balanceOf(customer.accounts[0])).toBeVisible(); // accounts loaded
  });

  test('transfer money and see the new balance and history @smoke', async ({ bank, customer, otherCustomer }) => {
    const [from] = customer.accounts;

    await bank.transfer({ from, to: otherCustomer.accounts[0], amount: '125.50', description: 'Concert tickets' });

    await expect(bank.transferSuccess).toHaveText(`Sent €125.50 to ${otherCustomer.accounts[0]}.`);
    await expect(bank.balanceOf(from)).toHaveText('€874.50');

    const row = bank.transactionRows.first();
    await expect(row).toContainText('Concert tickets');
    await expect(row).toContainText('-€125.50');
    await expect(row).toContainText('€874.50');

    // Double-check in the back end that the other customer really received it.
    expect(await otherCustomer.api.balance(otherCustomer.accounts[0])).toBe(225.5);
  });

  test('history starts empty', async ({ bank }) => {
    await expect(bank.noTransactions).toBeVisible();
    await expect(bank.transactionRows).toHaveCount(0);
  });

  test('history can be switched to another account', async ({ bank, customer }) => {
    const [checking, savings] = customer.accounts;
    await bank.transfer({ from: checking, to: savings, amount: '20' });
    await expect(bank.transferSuccess).toBeVisible();

    await bank.historyAccount.selectOption(savings);

    await expect(bank.transactionRows).toHaveCount(1);
    await expect(bank.transactionRows.first()).toContainText('€20.00');
    await expect(bank.transactionRows.first()).toContainText(checking);
  });

  test('insufficient funds shows an error and the balance stays the same', async ({ bank, customer, otherCustomer }) => {
    await bank.transfer({ from: customer.accounts[1], to: otherCustomer.accounts[0], amount: '500.01' });

    await expect(bank.transferError).toHaveText('Insufficient funds');
    await expect(bank.balanceOf(customer.accounts[1])).toHaveText('€500.00');
  });

  const invalid = [
    { case: 'invalid account number', to: '12345', amount: '10', error: 'toAccount must look like ACC-1234' },
    { case: 'unknown account', to: 'ACC-999999', amount: '10', error: 'Recipient account not found' },
    { case: 'zero amount', to: 'ACC-999999', amount: '0', error: 'amount must be greater than 0' },
    { case: 'empty amount', to: 'ACC-999999', amount: '', error: 'Please enter an amount.' },
    { case: 'more than 2 decimals', to: 'ACC-999999', amount: '1.005', error: 'amount at most 2 decimal places' },
  ];
  for (const row of invalid) {
    test(`validation: ${row.case}`, async ({ bank, customer }) => {
      await bank.transfer({ to: row.to, amount: row.amount });
      await expect(bank.transferError).toHaveText(row.error);
      await expect(bank.balanceOf(customer.accounts[0])).toHaveText('€1,000.00');
    });
  }

  test('comma works as decimal separator', async ({ bank, customer }) => {
    await bank.transfer({ to: customer.accounts[1], amount: '10,25' });
    await expect(bank.balanceOf(customer.accounts[0])).toHaveText('€989.75');
  });
});

test.describe('Security in the browser', () => {
  test('HTML in a description is shown as text, not run (XSS)', async ({ page, bank, customer }) => {
    const xss = '<img src=x onerror="window.__xss=1">';
    await customer.api.transfer({ fromAccount: customer.accounts[0], toAccount: customer.accounts[1], amount: 1, description: xss });

    await bank.goto();
    await bank.login(customer.username, customer.password);

    await expect(bank.transactionRows.first()).toContainText(xss);
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(page.locator('[data-testid=transactions] img')).toHaveCount(0);
  });

  test('expired session sends the user back to login', async ({ page, bank, request, customer }) => {
    const { token } = await (await request.post('/api/test/token', { data: { username: customer.username, ttlSeconds: 2 } })).json();
    await bank.goto();
    await page.evaluate(([t]) => { sessionStorage.setItem('token', t); sessionStorage.setItem('name', 'Ana'); }, [token]);
    await page.waitForTimeout(2_500); // let the token expire

    await page.reload();

    await expect(bank.loginError).toHaveText('Your session has expired. Please log in again.');
    await expect(bank.loginButton).toBeVisible();
  });

  test('password is not kept in the page after login', async ({ bank, customer }) => {
    await bank.goto();
    await bank.login(customer.username, customer.password);
    await expect(bank.welcome).toBeVisible();
    await expect(bank.password).toHaveValue('');
  });
});
