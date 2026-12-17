import { readFile } from 'node:fs/promises';
import { Buffer } from 'node:buffer';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { expect, test } from '@playwright/test';

test('sample uses the analyzer and downloads both browser-generated reports without sending project data', async ({ page, context }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const network: string[] = [];
  context.on('request', request => network.push(request.method() + ' ' + new URL(request.url()).origin));
  await page.goto('/');
  await expect(page.getByText('Your ZIP stays in this browser', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Try sample project' }).click();
  await expect(page.getByRole('heading', { name: 'field-notes-demo' })).toBeVisible();
  await expect(page.getByText('2 SQL migration files', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Needs your attention' }).locator('..')).toContainText('VITE_SUPABASE_URL');
  for (const filename of ['SETUP.md', '.env.example']) {
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: 'Download ' + filename, exact: true }).click(),
    ]);
    if (filename === '.env.example') expect(['.env.example', 'env.example']).toContain(download.suggestedFilename());
    else expect(download.suggestedFilename()).toBe(filename);
    const contents = await readFile(await download.path(), 'utf8');
    if (filename === 'SETUP.md') expect(contents).toContain('2 SQL migration files');
    else expect(contents).toBe('VITE_SUPABASE_ANON_KEY=\nVITE_SUPABASE_URL=\n');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
  expect(network.every(item => item === 'GET http://127.0.0.1:4179')).toBe(true);
});

test('different ZIP yields different evidence and invalid ZIP yields an error', async ({ page }) => {
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await zip.add('package.json', new TextReader(JSON.stringify({name:'second-project',packageManager:'bun@1.2.0',dependencies:{vite:'*',react:'*'},scripts:{dev:'vite'}})));
  await zip.add('src/index.tsx', new TextReader('const flag = process.env.A_DIFFERENT_SETTING;'));
  const blob = await zip.close();
  await page.goto('/');
  const bytes = [...new Uint8Array(await blob.arrayBuffer())];
  const transfer = await page.evaluateHandle(data => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(data)], 'second.zip', { type: 'application/zip' }));
    return dt;
  }, bytes);
  await page.getByRole('region', { name: 'Project ZIP' }).dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  await expect(page.getByRole('heading', { name: 'second-project' })).toBeVisible();
  await expect(page.getByText('bun run dev', { exact: true })).toBeVisible();
  await expect(page.getByText('0 SQL migration files', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Needs your attention' }).locator('..')).toContainText('A_DIFFERENT_SETTING');
  await page.getByRole('button', { name: 'Analyze another ZIP' }).click();
  await page.getByLabel('Choose project ZIP file').setInputFiles({ name: 'invalid.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
  await expect(page.getByRole('alert')).toContainText('not a readable ZIP');
});
