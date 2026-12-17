import { ArchiveError, openZip, sourceFile } from './zip';
import { sourceNames, templateNames } from './env';

type Manager = 'npm' | 'pnpm' | 'yarn' | 'bun';
const lockfiles: Readonly<Record<string, Manager>> = {
  'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun',
};
const install: Record<Manager, string> = { npm: 'npm install', pnpm: 'pnpm install', yarn: 'yarn install', bun: 'bun install' };
const sort = (set: Set<string>) => [...set].sort();
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function detectManager(declaration: unknown, paths: Set<string>) {
  const managers = new Set(Object.entries(lockfiles).filter(([filename]) => paths.has(filename)).map(([, manager]) => manager));
  const declared = typeof declaration === 'string' ? /^(npm|pnpm|yarn|bun)@\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.+-]+)?$/.exec(declaration) : null;
  if (declared) managers.add(declared[1] as Manager);
  if (managers.size > 1 || (declaration !== undefined && !declared)) {
    return { manager: null, managerNote: 'Package manager is ambiguous: the declaration is unsupported or conflicts with lockfile evidence. Check with the export owner before installing.' };
  }
  const manager = [...managers][0] ?? null;
  return { manager, managerNote: declared ? 'Declared in package.json.' : manager ? 'Detected from a lockfile.' : 'No supported package manager declaration or lockfile found. Ask the export owner before installing.' };
}

export async function analyzeZip(input: Blob) {
  const archive = await openZip(input);
  try {
    const roots = archive.paths.filter(path => /^(?:[^/]+\/)?package\.json$/.test(path));
    if (roots.length > 1) throw new ArchiveError('Multiple possible project roots. ZIP one project folder at a time.');
    if (!roots.length) {
      if (archive.paths.some(path => path.endsWith('/package.json'))) {
        throw new ArchiveError('No package.json at the ZIP root or one folder below. ZIP the project folder directly.');
      }
      throw new ArchiveError('No package.json found. Choose an exported project ZIP, not the built website.');
    }
    const prefix = roots[0].slice(0, -'package.json'.length);
    const files = archive.paths.filter(path => path.startsWith(prefix));
    const relative = new Set(files.map(path => path.slice(prefix.length)));
    const packageText = await archive.readText(roots[0]);
    let manifest: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(packageText.replace(/^\uFEFF/, ''));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      manifest = object(parsed);
    } catch { throw new ArchiveError('The project’s package.json is not a valid JSON object. Fix it and export the project again.'); }
    const name = typeof manifest.name === 'string' && /^(?:@[a-z\d][\w.-]*\/)?[a-z\d][\w.-]{0,99}$/i.test(manifest.name)
      && manifest.name.length <= 120 ? manifest.name : 'Unnamed project';
    const deps = { ...object(manifest.dependencies), ...object(manifest.devDependencies), ...object(manifest.peerDependencies), ...object(manifest.optionalDependencies) };
    const vite = Object.hasOwn(deps, 'vite');
    const react = Object.hasOwn(deps, 'react');
    const supabase = Object.hasOwn(deps, '@supabase/supabase-js');
    const supported = vite && react;
    const migrations = [...relative].filter(path => /^supabase\/migrations\/.+\.sql$/i.test(path)).length;
    const scripts = Object.entries(object(manifest.scripts))
      .filter(([key, value]) => /^[a-z\d][\w:.-]{0,63}$/i.test(key) && typeof value === 'string' && value.trim()).map(([key]) => key).sort();
    const { manager, managerNote } = detectManager(manifest.packageManager, relative);
    const commands: { label: string; value: string }[] = [];
    if (supported && manager) {
      commands.push({ label: 'Install dependencies', value: manager === 'npm' && (relative.has('package-lock.json') || relative.has('npm-shrinkwrap.json')) ? 'npm ci' : install[manager] });
      if (scripts.includes('dev')) commands.push({ label: 'Start development server', value: manager + ' run dev' });
      if (scripts.includes('build')) commands.push({ label: 'Build', value: manager + ' run build' });
    }
    const templates = ['.env.example', '.env.sample'].filter(path => relative.has(path));
    const documented = new Set<string>();
    for (const template of templates) {
      for (const key of templateNames(await archive.readText(prefix + template))) documented.add(key);
    }
    const referenced = new Set<string>();
    const builtins = new Set<string>();
    let scanned = 0;
    for (const path of files) {
      if (!sourceFile(path.slice(prefix.length))) continue;
      const found = sourceNames(path, await archive.readText(path));
      scanned++;
      for (const key of found.names) referenced.add(key);
      for (const key of found.builtins) builtins.add(key);
    }
    return {
      name, wrapped: Boolean(prefix), vite, react, supported, supabase, migrations, scripts, manager, managerNote, commands,
      env: {
        templates, scanned, referenced: sort(referenced), documented: sort(documented), builtins: sort(builtins),
        undocumented: sort(new Set([...referenced].filter(key => !documented.has(key)))),
        names: sort(new Set([...referenced, ...documented])),
      },
    };
  } finally { await archive.close(); }
}

export type AnalysisResult = Awaited<ReturnType<typeof analyzeZip>>;
