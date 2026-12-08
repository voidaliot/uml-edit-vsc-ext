import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { downloadAndUnzipVSCode } from '@vscode/test-electron';

// Open a fixture using VS Code's normal file association and exercise the real nested webview.
// Everything writable, including Chromium's ephemeral loopback debugging port, is per run.
const root = resolve(process.env.UML_EXTENSION_PATH || '.');
const cache = resolve('.cache/graphical-native');
await mkdir(cache, { recursive: true });
const run = await mkdtemp(join(cache, 'run-'));
const profile = join(run, 'profile'), folder = join(run, 'diagrams');
await mkdir(join(profile, 'User'), { recursive: true });
await mkdir(folder);
await writeFile(join(profile, 'User', 'settings.json'), JSON.stringify({
  'workbench.startupEditor': 'none', 'workbench.colorTheme': process.env.UML_THEME || 'Default Dark Modern',
  'telemetry.telemetryLevel': 'off', 'update.mode': 'none', 'editor.accessibilitySupport': 'off',
}));
const file = join(folder, 'order-model.puml');
await copyFile(join(root, 'examples/order-model.puml'), file);
await copyFile(join(root, 'examples/order-model.puml.layout.json'), file + '.layout.json');
const binary = process.env.VSCODE_EXECUTABLE_PATH || await downloadAndUnzipVSCode({ version: '1.104.3', cachePath: join(cache, 'vscode') });
const args = [folder, file, '--new-window', '--disable-extensions', '--disable-workspace-trust', '--skip-welcome',
  '--skip-release-notes', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  '--user-data-dir=' + profile, '--extensions-dir=' + join(run, 'extensions'), '--extensionDevelopmentPath=' + root];
const host = spawn(binary, args, { stdio: ['ignore', 'ignore', 'inherit'] });
let browser;
try {
  const portFile = join(profile, 'DevToolsActivePort');
  await expect.poll(async () => (await readFile(portFile, 'utf8').catch(() => '')).split('\n')[0], { timeout: 30000 }).toMatch(/^\d+$/);
  const port = (await readFile(portFile, 'utf8')).split('\n')[0];
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port);
  const context = browser.contexts()[0];
  const frame = async () => {
    let found;
    await expect.poll(async () => {
      for (const page of context.pages()) for (const f of page.frames()) {
        if (await f.locator('[data-element-id="Order"]').count().catch(() => 0)) { found = f; return true; }
      }
      return false;
    }, { timeout: 45000, message: 'VS Code opens the .puml fixture in the graphical editor' }).toBe(true);
    return found;
  };
  let editor = await frame();
  const page = editor.page();
  const imageDir = resolve(process.env.UML_SCREENSHOTS || run);
  await mkdir(imageDir, { recursive: true });
  const shot = name => page.screenshot({path: join(imageDir, name + '.png')});
  await editor.locator('[data-element-id="Order"] .node-title').click();
  if (process.argv.includes('--capture-only')) await shot('native-baseline');
  else {
    const canvas = await editor.locator('.react-flow__pane').boundingBox();
    const point = { x: canvas.x + 40, y: canvas.y + canvas.height * .68 };
    const tile = editor.locator('.palette-list button[aria-label="class"]');
    const drag = async (box, to) => {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 18 });
      await page.mouse.up();
    };
    await drag(await tile.boundingBox(), point);
    await editor.getByRole('textbox', { name: 'New element name' }).fill('Invoice');
    await editor.getByRole('button', { name: 'Add element', exact: true }).click();
    const node = id => editor.locator('.react-flow__node[data-id="' + id + '"]');
    await expect(node('Invoice')).toBeVisible();
    const initial = await node('Invoice').boundingBox();
    assert.ok(Math.abs(initial.x - point.x) < 3 && Math.abs(initial.y - point.y) < 3, 'drop uses pointer in the viewport');
    const heading = await node('Invoice').locator('.node-title').boundingBox();
    await drag(heading, { x: heading.x + heading.width / 2 + 40, y: heading.y + heading.height / 2 - 34 });
    const placed = await node('Invoice').boundingBox();
    assert.ok(Math.abs(placed.x - initial.x) > 15);
    await node('Invoice').hover();
    const handle = await node('Invoice').locator('[data-handleid="right"]').boundingBox();
    const target = await node('Order').locator('.node-title').boundingBox();
    await drag(handle, { x: target.x + target.width / 2, y: target.y + target.height / 2 });
    await editor.getByLabel('Relationship type').selectOption('..>');
    await editor.getByLabel('Relationship label').fill('bills');
    await editor.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(editor.locator('.react-flow__edge')).toHaveCount(3);
    await editor.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
    await expect(editor.locator('.react-flow__edge')).toHaveCount(2);
    await editor.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)', exact: true }).click();
    await expect(editor.locator('.react-flow__edge')).toHaveCount(3);
    await drag(await tile.boundingBox(), { x: target.x + target.width / 2, y: target.y + target.height / 2 });
    await expect(editor.getByRole('alert')).toContainText('compatible owner');
    await editor.getByRole('button', { name: 'Dismiss error' }).click();
    await node('Invoice').locator('.node-title').click();
    await page.keyboard.press('Control+s');
    await expect.poll(() => readFile(file, 'utf8')).toContain('Invoice ..> Order : bills');
    const getPlacement = async () => JSON.parse(await readFile(file + '.layout.json', 'utf8')).diagrams['diagram-1'].positions.Invoice;
    await expect.poll(getPlacement).toBeTruthy();
    const saved = await getPlacement();
    await shot('native-class');
    // Close the file and reopen it using the workbench's Quick Open command.
    await page.keyboard.press('Control+w');
    await expect.poll(() => editor.isDetached()).toBe(true);
    await page.keyboard.press('Control+p');
    await page.keyboard.type('order-model.puml');
    await page.keyboard.press('Enter');
    editor = await frame();
    await expect(node('Invoice')).toBeVisible();
    await expect(editor.locator('.react-flow__edge')).toHaveCount(3);
    assert.deepEqual(await getPlacement(), saved);
    const reopened = await node('Invoice').boundingBox();
    assert.ok(Math.abs(reopened.x - placed.x) < 3 && Math.abs(reopened.y - placed.y) < 3, 'reopen restores the saved position and viewport');
    console.log('PASS native palette drop, movement, handle-to-body dependency, invalid drop, undo, redo, save and reopen', saved);
  }
  console.log('Screenshots:', imageDir);
} finally {
  await browser?.close();
  host.kill();
}
