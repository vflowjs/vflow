import { expect, test } from './fixtures';

test('a demo opens in the playground, on a page the service worker isolates', async ({ page }) => {
  await page.goto('/docs/edges/curves');
  const link = page.getByRole('link', { name: 'Open in playground' }).first();
  await expect(link).toHaveAttribute('href', '/playground?demo=docs/edges/curves/CurvesDemoComponent');

  // The frame is not the patched `page.goto`, which waits for a flow: the flow of the playground is in a frame, and
  // comes after the packages are installed. The page loads twice: the second time through the service worker.
  await page.mainFrame().goto((await link.getAttribute('href'))!);
  await expect(page.getByRole('button', { name: 'curves-demo.component.ts' })).toHaveAttribute('aria-current', 'true');
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  await expect(page.getByRole('status')).toContainText('Installing the packages');
});

test('the playground says what it is for without a demo', async ({ page }) => {
  await page.mainFrame().goto('/playground');
  await expect(page.getByRole('heading', { level: 1, name: 'Playground' })).toBeVisible();
});
