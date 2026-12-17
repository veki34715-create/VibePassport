import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import sample from './sample.zip?url&inline';
import type { AnalysisResult } from './analysis';
import { attention, makeEnv, makeSetup, migrationText, notVerified } from './report';

type IconKind = 'box' | 'lock' | 'arrow' | 'download' | 'check' | 'info';
const icons: Record<IconKind, ReactNode> = {
  box: <><path d="m3 7 9-4 9 4v10l-9 4-9-4Z"/><path d="m3 7 9 4 9-4M12 11v10M7.5 5l9 4"/></>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v2"/></>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  download: <path d="M12 4v11m-4-4 4 4 4-4M5 16v4h14v-4"/>,
  check: <path d="m5 12 4 4L19 6"/>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/></>,
};
function Icon({ kind }: { kind: IconKind }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[kind]}</svg>;
}

type State =
  | { kind: 'idle' }
  | { kind: 'busy'; file: string }
  | { kind: 'error'; message: string }
  | { kind: 'done'; result: AnalysisResult };

function download(name: string, value: string) {
  const url = URL.createObjectURL(new Blob([value], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function Section({ title, icon, tone, children }: { title: string; icon: IconKind; tone: string; children: ReactNode }) {
  return <section className={'report-section ' + tone}>
    <h3><span className="badge"><Icon kind={icon}/></span>{title}</h3>
    {children}
  </section>;
}
function Evidence({ label, children }: { label: string; children: ReactNode }) {
  return <div className="evidence-row"><dt>{label}</dt><dd>{children}</dd></div>;
}
function Tokens({ values }: { values: string[] }) {
  return values.length ? <span className="tokens">{values.map(value => <code key={value}>{value}</code>)}</span> : <span className="quiet">None detected</span>;
}

export default function App() {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [drag, setDrag] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const worker = useRef<Worker | null>(null);
  const timer = useRef<number | null>(null);
  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (state.kind === 'done') heading.current?.focus();
  }, [state.kind]);

  function reset() {
    stop();
    setState({ kind: 'idle' });
    window.requestAnimationFrame(() => document.getElementById('choose')?.focus());
  }
  function analyze(input: Blob, label: string) {
    stop();
    setState({ kind: 'busy', file: label });
    const fail = (message: string) => { stop(); setState({ kind: 'error', message }); };
    try {
      const job = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.current = job;
      job.onmessage = ({ data }: MessageEvent<{ ok: true; result: AnalysisResult } | { ok: false; error: string }>) => {
        if (worker.current !== job) return;
        stop();
        setState(data.ok ? { kind: 'done', result: data.result } : { kind: 'error', message: data.error });
      };
      job.onerror = () => fail('The browser could not start the analyzer. Try the app in a current browser via its HTTP server.');
      timer.current = window.setTimeout(() => fail('Analysis took too long. Try a ZIP with fewer or smaller files.'), 30_000);
      job.postMessage(input);
    } catch { fail('The browser could not start the local analyzer. Try the app via its HTTP server.'); }
  }
  function trySample() {
    try {
      const bytes = Uint8Array.from(atob(sample.slice(sample.indexOf(',') + 1)), char => char.charCodeAt(0));
      analyze(new Blob([bytes], { type: 'application/zip' }), 'Field Notes sample');
    } catch { stop(); setState({ kind: 'error', message: 'The bundled sample could not be opened.' }); }
  }
  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDrag(false);
    const files = event.dataTransfer.files;
    if (files.length === 1) analyze(files[0], files[0].name);
    else if (files.length > 1) setState({ kind: 'error', message: 'Choose one ZIP at a time.' });
  }

  return <>
    <header className="top"><div className="top-inner">
      <a className="brand" href="./" aria-label="VibePassport home"><span className="brand-icon"><Icon kind="box"/></span>VibePassport</a>
      <span className="top-tag"><span/> LOCAL PROJECT INSPECTOR</span>
    </div></header>
    <main>
      {state.kind !== 'done' ? <>
        <section className="intro" aria-labelledby="headline">
          <div className="intro-copy">
            <p className="kicker"><span/> FOR LOVABLE EXPORTS</p>
            <h1 id="headline">You exported<br className="headline-break"/> your app.</h1>
            <p className="subhead">Find out what it takes to run it.</p>
            <p className="blurb">Drop in a project ZIP for a plain-English setup report, a handoff guide, and a blank environment template.</p>
          </div>
          <div className="art" aria-hidden="true">
            <span className="art-orbit orbit-1"/><span className="art-orbit orbit-2"/>
            <span className="art-coordinate">FIG. 01 / PROJECT HANDOFF</span>
            <div className="art-doc"><span className="art-fold"/><span className="art-zip">.ZIP</span><i/><i/><i/></div>
            <div className="art-stamp"><Icon kind="check"/><span>LOCAL<br/>INSPECTION</span></div>
          </div>
        </section>
        {state.kind === 'busy' ? <section className="drop busy" aria-busy="true">
          <span className="spinner" aria-hidden="true"/>
          <h2 role="status">Analyzing your ZIP…</h2><p>{state.file}</p>
          <button type="button" className="secondary" onClick={reset}>Cancel</button>
        </section> : <>
          <section aria-label="Project ZIP" className={'drop' + (drag ? ' dragging' : '')}
            onDragOver={event => { event.preventDefault(); setDrag(true); }}
            onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDrag(false); }}
            onDrop={onDrop}>
            <span className="drop-icon"><Icon kind="box"/></span>
            <div className="drop-copy"><h2>Drop your project ZIP here</h2><p>Vite + React exports, with or without Supabase. Up to 24 MiB.</p></div>
            <div className="pick">
              <input ref={picker} type="file" accept=".zip,application/zip" aria-label="Choose project ZIP file" hidden
                onChange={event => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if (file) analyze(file, file.name); }}/>
              <button type="button" id="choose" onClick={() => picker.current?.click()} className="primary" aria-describedby="privacy">Choose ZIP <Icon kind="arrow"/></button>
              <p id="privacy" className="privacy"><Icon kind="lock"/> Your ZIP stays in this browser</p>
            </div>
          </section>
          {state.kind === 'error' && <p className="error" role="alert"><Icon kind="info"/>{state.message}</p>}
          <div className="sample-row"><span>No export handy?</span><button type="button" className="text-button" onClick={trySample}>Try sample project <Icon kind="arrow"/></button></div>
        </>}
      </> : <div className="report">
        <div className="report-top">
          <div><p className="kicker"><span/> YOUR SETUP REPORT</p>
            <h1 ref={heading} tabIndex={-1}>{state.result.name}</h1>
            <p className="blurb">{state.result.supported ? 'Vite + React project' : 'Unsupported project stack'} · {state.result.wrapped ? 'Project inside one folder' : 'Project at ZIP root'}</p>
          </div>
          <button type="button" className="secondary" onClick={reset}>Analyze another ZIP</button>
        </div>
        <div className="report-grid">
          <Section title="Found in your project" icon="check" tone="found">
            <dl>
              <Evidence label="Stack">{[state.result.vite && 'Vite', state.result.react && 'React'].filter(Boolean).join(' + ') || 'Vite and React not detected'}</Evidence>
              <Evidence label="Package manager">{state.result.manager ?? 'Not determined'}</Evidence>
              <Evidence label="Available scripts"><Tokens values={state.result.scripts}/></Evidence>
              <Evidence label="Supabase">{state.result.supabase ? 'Supabase JS dependency detected' : 'Supabase JS dependency not detected'}<br/><strong>{migrationText(state.result)}</strong></Evidence>
              <Evidence label="Env references"><Tokens values={state.result.env.referenced}/></Evidence>
              <Evidence label="Template names"><Tokens values={state.result.env.documented}/></Evidence>
              {state.result.env.builtins.length > 0 && <Evidence label="Vite built-ins"><Tokens values={state.result.env.builtins}/></Evidence>}
            </dl>
            {state.result.commands.length > 0 && <div className="commands"><h4>Suggested local commands</h4>
              <p>Review package scripts before running them.</p>
              {state.result.commands.map(command => <div key={command.label}><span>{command.label}</span><code>{command.value}</code></div>)}
            </div>}
          </Section>
          <div className="report-side">
            <Section title="Needs your attention" icon="info" tone="attention">
              <ul>{(attention(state.result).length ? attention(state.result) : ['Review the setup and verify it locally.']).map(item => <li key={item}>{item}</li>)}</ul>
              {state.result.env.undocumented.length > 0 && <div className="undocumented"><Tokens values={state.result.env.undocumented}/></div>}
            </Section>
            <Section title="Not verified" icon="info" tone="unknown"><ul>{notVerified.map(item => <li key={item}>{item}</li>)}</ul></Section>
          </div>
        </div>
        <section className="downloads" aria-label="Report downloads">
          <div><h2>Take the handoff with you.</h2><p>Share the setup guide. Fill in the blank values separately. If your browser saves env.example, rename it to .env.example.</p></div>
          <div className="download-buttons">
            <button type="button" className="primary" onClick={() => download('SETUP.md', makeSetup(state.result))}><Icon kind="download"/> Download SETUP.md</button>
            <button type="button" className="secondary" onClick={() => download('.env.example', makeEnv(state.result))}><Icon kind="download"/> Download .env.example</button>
          </div>
        </section>
      </div>}
      <footer><span><Icon kind="lock"/> Browser-only analysis. No uploads, accounts, or analytics.</span>
        <a href="https://github.com/veki34715-create/VibePassport">Source on GitHub <Icon kind="arrow"/></a></footer>
    </main>
  </>;
}
