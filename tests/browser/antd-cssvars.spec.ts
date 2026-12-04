import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

const legacy = '/react17-arco262-ts4/dist/?antd-cssvars';
const light = 'rgb(255, 255, 255)';
const dark = 'rgb(20, 20, 20)';
const themeScope = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const control = (page: Page, name: string) => themeScope(page, name === 'host' ? 'inherited' : name)
  .getByRole('button', { name: name + ' button' });
const key = (page: Page, name: string) => control(page, name)
  .evaluate(element => [...element.classList].find(token => token.startsWith('css-var-')));

test('@m1 keeps React 17 Ant Design CSS variables scoped across mounts and a theme change', async ({ page }) => {
  for (const suffix of ['', '&reverse']) {
    await page.goto(legacy + suffix);
    await expect(control(page, 'light')).toHaveCSS('background-color', light);
    await expect(control(page, 'dark')).toHaveCSS('background-color', dark);
    await expect(control(page, 'host')).toHaveCSS('background-color', light);
    const lightKey = await key(page, 'light');
    const darkKey = await key(page, 'dark');
    expect(lightKey).toBeTruthy();
    expect(darkKey).toBeTruthy();
    expect(new Set([lightKey, darkKey, await key(page, 'host')]).size).toBe(3);
    expect(await key(page, 'host')).toBe('css-var-fixture-host');
    expect(await control(page, 'dark').evaluate(element =>
      getComputedStyle(element).getPropertyValue('--fixture-color-bg-container').trim())).toBe('#141414');
    const lightScope = themeScope(page, 'light').locator('[data-og-theme]');
    const darkScope = themeScope(page, 'dark').locator('[data-og-theme]');
    await expect(lightScope).toHaveAttribute('lang', 'en-US');
    await expect(darkScope).toHaveAttribute('lang', 'zh-CN');
    await expect(lightScope).toHaveCSS('--og-bg', '#ffffff');
    await expect(darkScope).toHaveCSS('--og-bg', '#141414');

    await control(page, 'dark').hover();
    const tip = themeScope(page, 'dark').getByText('dark tooltip', { exact: true });
    await expect(tip).toBeVisible();
    expect(await tip.evaluate(element => element.closest('[data-og-theme]')?.parentElement?.getAttribute('aria-label'))).toBe('dark');
    await expect(themeScope(page, 'light').getByText('dark tooltip', { exact: true })).toHaveCount(0);
    expect(await tip.evaluate((element, scopeKey) => element.closest('.ant-tooltip')?.classList.contains(scopeKey!), darkKey)).toBe(true);

    const toggle = page.getByRole('button', { name: 'Toggle light grid theme' });
    await toggle.click();
    await expect(control(page, 'light')).toHaveCSS('background-color', dark);
    await expect(lightScope).toHaveCSS('--og-bg', '#141414');
    expect(await key(page, 'light')).toBe(lightKey);
    expect(await key(page, 'dark')).toBe(darkKey);
    await toggle.click();
    await expect(control(page, 'light')).toHaveCSS('background-color', light);
    await expect(control(page, 'dark')).toHaveCSS('background-color', dark);
  }
});

test('@m1 keeps React 17 Ant Design CSS variable keys valid in development mode', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', message => {
    if (message.text().includes('Missing key') && message.text().includes('cssVar')) warnings.push(message.text());
  });
  await page.goto(legacy.replace('/dist/', '/dist-development/'));
  await expect(control(page, 'light')).toHaveCSS('background-color', light);
  await expect(control(page, 'dark')).toHaveCSS('background-color', dark);
  await expect(control(page, 'host')).toHaveCSS('background-color', light);
  expect(await key(page, 'host')).toBe('css-var-fixture-host');
  expect(warnings).toEqual([]);
});

test('@m1 keeps modern CSS variable keys and the Ant Design 5.0 theme path compatible', async ({ page }) => {
  await page.goto('/react19-arco266-antd529/dist/?antd-cssvars');
  await expect(control(page, 'light')).toHaveCSS('background-color', light);
  await expect(control(page, 'dark')).toHaveCSS('background-color', dark);
  const lightKey = await key(page, 'light');
  const darkKey = await key(page, 'dark');
  expect(lightKey).toBeTruthy();
  expect(darkKey).toBeTruthy();
  expect(lightKey).not.toBe(darkKey);
  expect(await key(page, 'host')).toBe('css-var-fixture-host');

  await page.goto('/react18-arco-antd/dist/?antd-cssvars=off');
  await expect(control(page, 'light')).toHaveCSS('background-color', light);
  await expect(control(page, 'dark')).toHaveCSS('background-color', dark);
  expect(await key(page, 'light')).toBeUndefined();
  expect(await key(page, 'dark')).toBeUndefined();
});
