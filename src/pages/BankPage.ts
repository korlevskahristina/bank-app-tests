import type { Locator, Page } from '@playwright/test';

/** Demo Bank is a single page; this object covers the login form and the dashboard. */
export class BankPage {
  // login
  readonly username: Locator;
  readonly password: Locator;
  readonly loginButton: Locator;
  readonly loginError: Locator;
  // dashboard
  readonly welcome: Locator;
  readonly logoutButton: Locator;
  readonly accounts: Locator;
  readonly transferFrom: Locator;
  readonly transferTo: Locator;
  readonly transferAmount: Locator;
  readonly transferDescription: Locator;
  readonly transferButton: Locator;
  readonly transferError: Locator;
  readonly transferSuccess: Locator;
  readonly historyAccount: Locator;
  readonly transactionRows: Locator;
  readonly noTransactions: Locator;

  constructor(readonly page: Page) {
    const id = (testId: string) => page.getByTestId(testId);
    this.username = page.getByLabel('Username');
    this.password = page.getByLabel('Password');
    this.loginButton = page.getByRole('button', { name: 'Log in' });
    this.loginError = id('login-error');
    this.welcome = id('welcome');
    this.logoutButton = page.getByRole('button', { name: 'Log out' });
    this.accounts = id('accounts');
    this.transferFrom = id('transfer-from');
    this.transferTo = id('transfer-to');
    this.transferAmount = id('transfer-amount');
    this.transferDescription = id('transfer-description');
    this.transferButton = page.getByRole('button', { name: 'Send' });
    this.transferError = id('transfer-error');
    this.transferSuccess = id('transfer-success');
    this.historyAccount = id('history-account');
    this.transactionRows = id('transaction-row');
    this.noTransactions = id('no-transactions');
  }

  async goto() {
    await this.page.goto('/');
  }

  async login(username: string, password: string) {
    await this.username.fill(username);
    await this.password.fill(password);
    await this.loginButton.click();
  }

  balanceOf(accountId: string): Locator {
    return this.page.getByTestId(`account-${accountId}`).getByTestId('balance');
  }

  async transfer({ from, to, amount, description = '' }: { from?: string; to: string; amount: string; description?: string }) {
    if (from) await this.transferFrom.selectOption(from);
    await this.transferTo.fill(to);
    await this.transferAmount.fill(amount);
    await this.transferDescription.fill(description);
    await this.transferButton.click();
  }
}
