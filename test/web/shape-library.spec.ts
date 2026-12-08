import { test, expect, type Page, type Locator } from '@playwright/test';

const source = async (page: Page) => {
  await page.getByRole('button', { name: 'Edit PlantUML source in canvas' }).click();
  const value = await page.getByRole('textbox', { name: 'PlantUML source', exact: true }).inputValue();
  await page.getByRole('button', { name: 'Close source editor' }).click();
  return value;
};
const tile = (page: Page, kind: string) => page.locator('.palette-list').getByRole('button', { name: kind, exact: true });
const node = (page: Page, id: string) => page.locator('.react-flow__node').filter({ has: page.locator('[data-element-id="' + id + '"]') });
async function drag(page: Page, from: Locator, x: number, y: number) {
  await from.scrollIntoViewIfNeeded();
  const rect = (await from.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down(); await page.mouse.move(x, y, { steps: 12 }); await page.mouse.up();
}
async function nameShape(page: Page, name: string) {
  await page.getByRole('textbox', { name: 'New element name' }).fill(name);
  await page.getByRole('button', { name: 'Add element', exact: true }).click();
}

test('place at non-default zoom, reject a classifier as owner and connect by keyboard', async ({ page }) => {
  await page.goto('/?example=class');
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  const zoom = page.getByRole('button', { name: 'Reset zoom to 100%' });
  await expect(zoom).toHaveText('83%');
  const canvas = (await page.locator('.react-flow__pane').boundingBox())!;
  const x = canvas.x + 60, y = canvas.y + canvas.height * .7;
  await drag(page, tile(page, 'class'), x, y);
  await nameShape(page, 'Invoice');
  const added = node(page, 'Invoice');
  await expect(added).toBeVisible();
  const placed = (await added.boundingBox())!;
  expect(Math.abs(placed.x - x)).toBeLessThan(2);
  expect(Math.abs(placed.y - y)).toBeLessThan(2);
  await drag(page, tile(page, 'enum'), placed.x + 12, placed.y + 10);
  await expect(page.getByRole('alert')).toContainText('compatible owner');
  await page.getByRole('button', { name: 'Dismiss error' }).click();
  const connect = page.getByRole('button', { name: 'Connect elements', exact: true });
  await connect.focus(); await page.keyboard.press('Enter');
  await page.getByLabel('Source element').selectOption('Invoice'); await page.getByLabel('Target element').selectOption('Order');
  await page.getByLabel('Relationship type').selectOption('..>'); await page.getByLabel('Relationship label').fill('bills');
  await page.keyboard.press('Enter');
  expect(await source(page)).toContain('Invoice ..> Order : bills');
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
  expect(await source(page)).not.toContain('bills');
  await page.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)', exact: true }).click();
  expect(await source(page)).toContain('Invoice ..> Order : bills');
});

test('drop a state marker on its owner and cancel a palette drag without editing', async ({ page }) => {
  await page.goto('/?example=state');
  const initial = await source(page);
  const state = node(page, 'Submitted');
  const rect = (await state.boundingBox())!;
  await drag(page, tile(page, 'final'), rect.x + rect.width / 2, rect.y + rect.height / 2);
  expect(await source(page)).toContain('Submitted --> [*]');
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
  expect(await source(page)).toBe(initial);
  const button = tile(page, 'state');
  const at = (await button.boundingBox())!;
  await page.mouse.move(at.x + 5, at.y + 5);
  await page.mouse.down(); await page.mouse.move(rect.x, rect.y, { steps: 6 });
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'Add element' })).toHaveCount(0);
  expect(await source(page)).toBe(initial);
});


test('preserves the filtered shape library and keyboard focus after creation', async ({ page }) => {
  await page.goto('/?example=archimate');
  const filter = page.getByRole('searchbox', { name: 'Filter shapes' });
  await filter.fill('process');
  const process = tile(page, 'Business_Process');
  await process.focus(); await page.keyboard.press('Enter'); await nameShape(page, 'Dispatch');
  await expect(filter).toHaveValue('process');
  await expect(process).toBeFocused();
  expect(await source(page)).toContain('Dispatch');
});

test('adding a duplicate idea preserves the old idea’s placement through undo and redo', async ({ page }) => {
  const input = '@startmindmap\n* Root\n** First\n** Second\n*** Same\n@endmindmap';
  await page.addInitScript(value => Object.defineProperty(window, '__ALIOT_INITIAL_SOURCE__', { value }), input);
  await page.goto('/');
  const named = (value: string) => page.locator('.react-flow__node').filter({ has: page.getByText(value, { exact: true }) });
  const original = named('Same');
  const box = (await original.boundingBox())!;
  await drag(page, original.locator('.node-title'), box.x + box.width / 2 + 91, box.y + box.height / 2 + 57);
  const saved = await original.evaluate(element => (element as HTMLElement).style.transform);
  await named('First').locator('.node-title').click();
  await tile(page, 'idea').click(); await nameShape(page, 'Same');
  await expect(original).toHaveCount(2);
  await expect.poll(() => original.nth(1).evaluate(element => (element as HTMLElement).style.transform)).toBe(saved);
  await page.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
  await expect(original).toHaveCount(1);
  expect(await original.evaluate(element => (element as HTMLElement).style.transform)).toBe(saved);
  await page.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)', exact: true }).click();
  await expect(original).toHaveCount(2);
  expect(await original.nth(1).evaluate(element => (element as HTMLElement).style.transform)).toBe(saved);
});

test('activate and deactivate a quoted sequence participant through the palette', async ({ page }) => {
  const input = '@startuml\nparticipant "A B"\nparticipant "A C"\n@enduml';
  await page.addInitScript(value => Object.defineProperty(window, '__ALIOT_INITIAL_SOURCE__', { value }), input);
  await page.goto('/');
  for (const kind of ['activate', 'deactivate']) {
    await node(page, 'A B').locator('.sequence-head').click();
    await tile(page, kind).click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await source(page)).toContain(kind + ' "A B"');
  }
  await expect(node(page, 'A B').locator('.activation-bar')).toHaveCount(1);
  await expect(node(page, 'A C').locator('.activation-bar')).toHaveCount(0);
});
