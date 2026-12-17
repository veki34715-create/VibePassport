import { readFile } from 'node:fs/promises';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import { analyzeZip } from '../src/analysis';
import { makeEnv, makeSetup } from '../src/report';
import { LIMITS, openZip } from '../src/zip';

const manifest = { name: 'other-app', dependencies: { react: '*' }, devDependencies: { vite: '*' }, scripts: { dev: 'vite' } };
async function zip(files: Record<string, string>) {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false, useCompressionStream: true });
  for (const [file, text] of Object.entries(files)) await writer.add(file, new TextReader(text));
  return writer.close();
}
const packageJson = JSON.stringify(manifest);

describe('ZIP analysis', () => {
  it('uses the bundled wrapped project, counts exactly two migrations and flags the URL', async () => {
    const demo = new Blob([await readFile(new URL('../src/sample.zip', import.meta.url))]);
    const r = await analyzeZip(demo);
    expect(r).toMatchObject({ name: 'field-notes-demo', wrapped: true, supported: true, supabase: true, migrations: 2, manager: 'npm' });
    expect(r.env.undocumented).toEqual(['VITE_SUPABASE_URL']);
    expect(makeEnv(r)).toBe('VITE_SUPABASE_ANON_KEY=\nVITE_SUPABASE_URL=\n');
    expect(makeSetup(r)).toContain('2 SQL migration files');
  });
  it('reports the absence of an env template, filters out comments and strings, and separates Vite built-ins', async () => {
    const r = await analyzeZip(await zip({
      'package.json': packageJson, 'pnpm-lock.yaml': '',
      'src/index.tsx': 'const x = import.meta.env.VITE_DATA; const m = import.meta.env.MODE; const z = process.env["EXAMPLE"]; /* process.env.COMMENT */ const s = "process.env.STRING";',
      'node_modules/ignored/index.js': 'process.env.NODE_MODULES',
      '.git/meta.ts': 'process.env.DOT_GIT',
      'dist/index.js': 'import.meta.env.DIST',
      '__MACOSX/build.js': 'import.meta.env.MAC',
    }));
    expect(r.env.templates).toEqual([]);
    expect(r.env.undocumented).toEqual(['EXAMPLE', 'VITE_DATA']);
    expect(r.env.builtins).toEqual(['MODE']);
    expect(r.commands.map(x => x.value)).toEqual(['pnpm install', 'pnpm run dev']);
    expect(makeSetup(r)).toContain('No .env.example or .env.sample');
    expect(makeSetup(r)).not.toContain('build\n');
  });
  it('does not expose template values, real env values, source contents, or raw script bodies', async () => {
    const r = await analyzeZip(await zip({
      'package.json': JSON.stringify({ ...manifest, packageManager: 'npm@10.1.0', scripts: { dev: 'vite --ignored=SCRIPT_SENTINEL' } }),
      '.env': 'REAL_KEY=REAL_SENTINEL',
      '.env.local': 'LOCAL_KEY=LOCAL_SENTINEL',
      '.env.secret.js': 'process.env.DO_NOT_READ',
      '.env.example': 'DUP=VALUE_SENTINEL\nMULTI="first\nFAKE_KEY=FAKE_VALUE\nlast"\n',
      '.env.sample': 'DUP=SAMPLE_SENTINEL\nOTHER=\n',
      'app.ts': 'process.env.DUP; /* SOURCE_SENTINEL */',
    }));
    const all = JSON.stringify(r) + makeSetup(r) + makeEnv(r);
    expect(all).not.toMatch(/SENTINEL|DO_NOT_READ|FAKE_KEY|FAKE_VALUE|REAL_KEY|LOCAL_KEY/);
    expect(makeEnv(r)).toBe('DUP=\nMULTI=\nOTHER=\n');
  });
  it('reports no package.json and rejects corrupt ZIPs', async () => {
    await expect(analyzeZip(await zip({ 'src/main.tsx': '' }))).rejects.toThrow('No package.json');
    await expect(analyzeZip(new Blob(['not a zip']))).rejects.toThrow('not a readable ZIP');
  });
  it('reports ambiguity instead of picking an arbitrary project or package manager', async () => {
    await expect(analyzeZip(await zip({ 'app/package.json': packageJson, 'another/package.json': packageJson }))).rejects.toThrow('Multiple possible project roots');
    const r = await analyzeZip(await zip({ 'package.json': packageJson, 'bun.lock': '', 'yarn.lock': '' }));
    expect(r.manager).toBeNull();
    expect(r.commands).toEqual([]);
    expect(r.managerNote).toContain('ambiguous');
  });
  it('reports partial evidence from unsupported stacks and ignores migration contents', async () => {
    const r = await analyzeZip(await zip({
      'package.json': JSON.stringify({ name: 'plain-js', packageManager: 'npm@10.4.0', dependencies: { '@supabase/supabase-js': '2.0.0' } }),
      'supabase/migrations/notes.sql': 'DO_NOT_SHOW\n'.repeat(LIMITS.file / 10),
      'index.js': 'process.env.HELLO',
    }));
    expect(r).toMatchObject({ supported: false, supabase: true, migrations: 1 });
    expect(r.commands).toEqual([]);
    expect(makeSetup(r)).not.toContain('DO_NOT_SHOW');
  });
  it('enforces compressed size, per-file and cumulative text limits', async () => {
    await expect(analyzeZip(new Blob([new Uint8Array(LIMITS.archive + 1)]))).rejects.toThrow('24 MiB');
    await expect(analyzeZip(await zip({ 'package.json': packageJson, 'big.ts': ' '.repeat(LIMITS.file + 1) }))).rejects.toThrow('512 KiB');
    const entries = Object.fromEntries(Array.from({ length: 13 }, (_, i) => ['src/' + i + '.ts', ' '.repeat(LIMITS.file)]));
    await expect(analyzeZip(await zip({ 'package.json': packageJson, ...entries }))).rejects.toThrow('6 MiB');
  });
  it('does not allow reading non-text entries or real env even via the low-level reader', async () => {
    const input = await zip({ 'package.json': packageJson, '.env': 'private', 'photo.jpg': 'binary placeholder' });
    const reader = await openZip(input);
    try {
      await expect(reader.readText('.env')).rejects.toThrow('allowlist');
      await expect(reader.readText('photo.jpg')).rejects.toThrow('allowlist');
    } finally { await reader.close(); }
  });
});
