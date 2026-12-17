import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures';

test.describe('Accessibility', () => {
  test('login page has no WCAG A/AA violations', async ({ page, bank }) => {
    await bank.goto();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  test('dashboard has no WCAG A/AA violations', async ({ page, bank, customer }) => {
    await bank.goto();
    await bank.login(customer.username, customer.password);
    await expect(bank.welcome).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });

  test('a transfer can be done with the keyboard only', async ({ page, bank, customer }) => {
    await bank.goto();
    await bank.username.focus();
    await page.keyboard.type(customer.username);
    await page.keyboard.press('Tab');
    await page.keyboard.type(customer.password);
    await page.keyboard.press('Enter');
    await expect(bank.balanceOf(customer.accounts[0])).toBeVisible();

    await bank.transferTo.focus();
    await page.keyboard.type(customer.accounts[1]);
    await page.keyboard.press('Tab');
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    await expect(bank.transferSuccess).toBeVisible();
  });
});
