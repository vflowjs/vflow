import { expect, test } from './fixtures';

test('a demo opens in the playground, on a page the service worker isolates', async ({ page }) => {
  await page.goto('/docs/edges/curves');
  const link = page.getByRole('link', { name: 'Open in playground' }).first();
  await expect(link).toHaveAttribute('href', '/playground?demo=docs/edges/curves/CurvesDemoComponent');

  // The frame is not the patched `page.goto`, which waits for a flow: the flow of the playground is in a frame, and
  // comes after the packages are installed. The page loads twice: the second time through the service worker.
  await page.mainFrame().goto((await link.getAttribute('href'))!);
  const file = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(file('curves-demo.component.ts')).toHaveAttribute('aria-current', 'true');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await expect(page.getByRole('status')).toContainText('Installing the packages');
  await expect(page.getByRole('region', { name: 'Terminal' })).toContainText('npm install');

  // A file made in the tree opens in the editor and is kept in the address, as every change is.
  await page.getByRole('button', { name: 'New file', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name of the file' }).fill('notes.json');
  await page.keyboard.press('Enter');
  await expect(file('notes.json')).toHaveAttribute('aria-current', 'true');
  await expect(page).toHaveURL(/#[\w-]+$/);

  // The rest of the site shows pictures of other sites, which an isolated page refuses: leaving loads a page anew.
  // The way back brings the changes with it.
  await page.getByRole('link', { name: 'vflow, home' }).click();
  await page.waitForURL(/\/$/);
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  await page.goBack();
  await expect(file('notes.json')).toBeVisible();

  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(file('notes.json')).toHaveCount(0);
  await expect(page).not.toHaveURL(/#/);
});

test('the playground says what it is for without a demo', async ({ page }) => {
  await page.mainFrame().goto('/playground');
  await expect(page.getByRole('heading', { level: 1, name: 'Playground' })).toBeVisible();
});
