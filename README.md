# VibePassport

**You exported your app. Find out what it takes to run it.**

Analyze a Lovable-style project ZIP in your browser and get a plain-English setup report, a downloadable `SETUP.md`, and a blank `.env.example`. VibePassport doesn't run or deploy your app.

## Run locally

Use Node.js 22.12+ (22.x) or Node.js 24 and npm:

```sh
git clone https://github.com/veki34715-create/VibePassport.git
cd VibePassport
npm ci
npm run dev
```

Open the URL Vite prints (usually http://127.0.0.1:5173). Click **Try sample project**. The bundled Field Notes ZIP reports exactly two SQL migration files and flags `VITE_SUPABASE_URL` as referenced but not documented.

To analyze your own project, ZIP the exported source, including `package.json`, any lockfile, source, optional environment templates and `supabase/migrations/`. Put the project files at the ZIP root or inside one top-level folder. Drop the ZIP on the page or use **Choose ZIP**. If your browser saves the template as `env.example`, rename it to `.env.example`. Review any suggested commands before running them: dependencies and package scripts can execute code on **your** machine.

```sh
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Browser tests serve the production build. Set `CHROMIUM_PATH` if you already have a compatible Chromium executable. To preview the build manually, use `npm run preview`.

## Supported inputs and limitations

- Standard, unencrypted ZIPs with UTF-8 project text. The MVP supports projects declaring both React and Vite. Other stacks get partial findings, not run instructions. Multiple possible shallow roots are rejected rather than guessed.
- npm, pnpm, Yarn and Bun can be detected from `packageManager` or a lockfile. Conflicting evidence doesn't produce a guessed command. Development and build commands require the corresponding scripts, and script bodies are not shown.
- Static direct references like `import.meta.env.VITE_API_URL` and `process.env.EXAMPLE`, including string-literal bracket notation, in JS, JSX, TS, and TSX. Dynamically constructed names, aliases, and destructuring are not resolved. References can be unused or shadowed; this isn't a deployment or runtime check. Vite built-ins are reported separately. Only root `.env.example` and `.env.sample` templates are examined, and only their variable names leave the analyzer.
- Supabase is identified by its JS package declaration and SQL file count under `supabase/migrations/`. SQL contents aren't opened. A count says nothing about applied migrations, database permissions, auth, storage, or readiness.

## Limits and privacy

| Limit | Value |
| --- | ---: |
| Compressed archive | 24 MiB |
| Entries, including directories and ignored entries | 2,500 |
| Expanded bytes per text file | 512 KiB |
| Expanded bytes across text files read | 6 MiB |
| Browser analysis timeout | 30 seconds |

The reader ignores directories such as `node_modules`, `.git`, `dist`, and `__MACOSX`. It reads only the selected manifest, the two allowed templates, and supported source files; lockfiles and migrations are checked by name only. The reader rejects unsafe paths, checks declared sizes, and checks byte counts as decompressed chunks arrive. If a limit is hit, the app stops with an error instead of returning a misleading partial report.

The ZIP and decoded text stay on your device. There is no backend, account, API key, analytics, or browser storage of projects or reports. VibePassport does not execute project code, install project dependencies, follow project URLs, or open real `.env` files. Template values are never included in the report or either download. Downloads are generated locally; the setup report includes identifiers, so review it before sharing.

## Code map

- `src/zip.ts`: archive paths, allowlist, streaming bounds
- `src/env.ts`: static source and template-name detection
- `src/analysis.ts`: project, package manager, environment, and Supabase evidence
- `src/report.ts`: plain-text downloads and shared findings
- `src/worker.ts`, `src/App.tsx`: isolated analysis and interaction
- `src/sample.zip`: synthetic fixture used by the app and tests

MIT licensed. The license covers this tool, not any projects you analyze.
