import { center, expect, flowPoint, test, touchscreen, viewport, type Locator, type Page } from './fixtures';

/** Every frame of the drop: where the card is, whether the preview or the node of the flow draws it. */
function recordCards(page: Page, text: string) {
  return page.evaluate((text) => {
    const frames: { left: number; top: number; width: number }[][] = [];
    const read = () => {
      const cards = [...document.querySelectorAll<HTMLElement>('[data-vx-drag-preview] > *, vflow docs-node')];
      const boxes = cards
        .filter((card) => card.textContent!.trim() === text && getComputedStyle(card).visibility === 'visible')
        .map((card) => card.getBoundingClientRect())
        .map(({ left, top, width }) => ({ left, top, width }));
      frames.push(boxes);
      if (frames.length < 30) requestAnimationFrame(read);
    };
    Object.assign(window, { cardFrames: frames });
    requestAnimationFrame(read);
  }, text);
}

const cardFrames = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { cardFrames: { left: number; top: number; width: number }[][] }).cardFrames,
  );

async function openDemo(page: Page, url: string, node: string): Promise<{ flow: Locator; item: Locator }> {
  await page.goto(url);
  const flow = page.locator('vflow').filter({ has: page.locator(`[data-v-node="${node}"]`) });
  await flow.scrollIntoViewIfNeeded();
  return { flow, item: page.getByRole('button', { name: 'Database' }) };
}

test('the dropped node takes the place of the preview without a gap or a jump', async ({ page }) => {
  const { flow, item } = await openDemo(page, '/packages/drag-drop', 'api');
  const { zoom } = await viewport(flow);
  const pane = (await flow.boundingBox())!;
  const drop = { x: pane.x + pane.width / 2, y: pane.y + pane.height - 90 };

  const from = await center(item);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(drop.x, drop.y, { steps: 10 });
  // The scale animation of the preview.
  await page.waitForTimeout(200);
  await recordCards(page, 'Database');
  await page.waitForTimeout(50);
  await page.mouse.up();
  await expect(page.locator('[data-vx-drag-preview]')).toHaveCount(0);
  await expect.poll(async () => (await cardFrames(page)).length).toBe(30);

  const frames = await cardFrames(page);
  expect(frames.every((cards) => cards.length > 0)).toBe(true);
  const [{ left, top, width }] = frames[0];
  // A card of the demo is 100 wide, and the pointer holds the preview in the middle, as it held the item.
  expect(width).toBeCloseTo(100 * zoom, 0);
  expect(left + width / 2).toBeCloseTo(drop.x, 0);
  for (const card of frames.flat()) {
    expect(Math.abs(card.left - left)).toBeLessThan(0.5);
    expect(Math.abs(card.top - top)).toBeLessThan(0.5);
    expect(Math.abs(card.width - width)).toBeLessThan(0.5);
  }
});

test('a touch drags a node from the palette', async ({ page }) => {
  const { flow, item } = await openDemo(page, '/packages/drag-drop', 'api');
  const pane = (await flow.boundingBox())!;
  const from = await center(item);
  const touch = await touchscreen(page);

  await touch('touchStart', [from]);
  for (let step = 1; step <= 5; step++) {
    const x = from.x + ((pane.x + pane.width / 2 - from.x) * step) / 5;
    await touch('touchMove', [{ x, y: from.y }]);
  }
  await expect(page.locator('[data-vx-drag-preview]')).toHaveCount(1);
  await touch('touchEnd');

  await expect(flow.locator('[data-v-root] docs-node').filter({ hasText: 'Database' })).toHaveCount(1);
  await expect(page.locator('[data-vx-drag-preview]')).toHaveCount(0);
});

test('a click, Enter and Space place a node, Escape cancels a drag', async ({ page }) => {
  const { flow, item } = await openDemo(page, '/packages/drag-drop', 'api');
  const placed = flow.locator('[data-v-root] docs-node').filter({ hasText: 'Database' });

  await item.click();
  await expect(placed).toHaveCount(1);
  await item.press('Enter');
  await expect(placed).toHaveCount(2);
  await item.press('Space');
  await expect(placed).toHaveCount(3);

  const from = await center(item);
  const pane = (await flow.boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(pane.x + pane.width / 2, pane.y + 60, { steps: 5 });
  await expect(page.locator('[data-vx-drag-preview]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-vx-drag-preview]')).toHaveCount(0);
  await page.mouse.up();
  await expect(placed).toHaveCount(3);
});

test('the recipe drops a node into the group', async ({ page }) => {
  const { flow, item } = await openDemo(page, '/examples/recipes/drag-and-drop-nodes', 'cluster');
  const cluster = (await flow.locator('[data-v-node="cluster"]').boundingBox())!;

  await item.dragTo(flow, {
    targetPosition: await flow.evaluate(
      (element, point) => {
        const { left, top } = element.getBoundingClientRect();
        return { x: point.x - left, y: point.y - top };
      },
      { x: cluster.x + cluster.width * 0.7, y: cluster.y + cluster.height * 0.7 },
    ),
  });

  const node = flow.locator('[data-v-root] [data-v-node]').filter({ hasText: 'Database' });
  // Only a child of the group offers to detach it.
  await expect(node.getByRole('button', { name: 'Detach' })).toBeVisible();
  const before = await flowPoint(node);
  await node.getByRole('button', { name: 'Detach' }).click();
  await expect(node.getByRole('button', { name: 'Attach' })).toBeVisible();
  expect(await flowPoint(node)).toEqual(before);
});
