import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { messages } from './locale';
import type { Language } from './locale';
import './style.css';

const Workflows = lazy(() => import('./workflows').then(module => ({ default: module.Workflows })));
const repo = 'https://github.com/Han-wangyu/opengrid-ui';
const initial = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en';
const snippet = `import { ProGrid } from '@opengrid-ui/pro';
import '@opengrid-ui/core/styles.css';
import '@opengrid-ui/pro/styles.css';

const invoices = [{ id: 'A-104', account: 'Lumen', total: 230 }];

<ProGrid
  rows={invoices}
  getRowId={row => row.id}
  columns={[
    { id: 'account', title: 'Account', query: true },
    { id: 'total', title: 'Total', valueType: 'money', sortable: true },
  ]}
/>`;

function App() {
  const [language, setLanguage] = useState<Language>(initial);
  const copy = messages[language];
  const liveUrl = `./benchmark/?sheet&embed&fps&lang=${language}`;
  useEffect(() => {
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en';
    const next = new URL(location.href);
    next.searchParams.set('lang', language);
    history.replaceState(history.state, '', next);
  }, [language]);

  return <>
    <header className="site-header">
      <nav className="frame" aria-label={language === 'zh' ? '主导航' : 'Primary'}>
        <a className="wordmark" href="#top"><span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>OpenGrid</a>
        <div className="nav-links">
          <a href="#live">{copy.live}</a><a href="#examples">{copy.examples}</a><a href="#guide">{copy.docs}</a>
        </div>
        <div className="header-actions">
          <select aria-label={copy.language} value={language} onChange={event => setLanguage(event.currentTarget.value === 'zh' ? 'zh' : 'en')}>
            <option value="en">English</option><option value="zh">简体中文</option>
          </select>
          <a className="repository" href={repo}>{copy.github} ↗</a>
        </div>
      </nav>
    </header>
    <main className="frame" id="top">
      <section className="hero">
        <div className="hero-copy">
          <h1>{copy.headline}</h1>
          <p>{copy.intro}</p>
          <div className="hero-links">
            <a className="primary" href="#live">{copy.openLive} <span aria-hidden="true">↓</span></a>
            <a className="secondary" href="#guide">{copy.start}</a>
          </div>
        </div>
        <dl className="hero-stats" aria-label={language === 'zh' ? '兼容性' : 'Compatibility'}>
          <div><dt>{copy.compat}</dt><dd>Arco + Ant Design</dd></div>
          <div><dt>{copy.typed}</dt><dd>ESM</dd></div>
          <div><dt>{copy.license}</dt><dd>{language === 'zh' ? '开源协议' : 'Open source'}</dd></div>
        </dl>
      </section>
      <section id="live" className="section live">
        <div className="section-heading">
          <div><h2>{copy.liveHeading}</h2><p>{copy.liveText}</p></div>
          <a href={`./benchmark/?engine=compare&lang=${language}`} target="_blank" rel="noreferrer">{copy.benchmark} ↗</a>
        </div>
        <iframe className="live-frame" src={liveUrl} title={copy.liveHeading} />
      </section>
      <section id="examples" className="section">
        <div className="section-heading"><div><h2>{copy.examplesHeading}</h2><p>{copy.exampleText}</p></div></div>
        <Suspense fallback={<p role="status">{copy.loading}</p>}><Workflows language={language} /></Suspense>
      </section>
      <section id="guide" className="section guide">
        <div><h2>{copy.quickHeading}</h2><p>{copy.install}</p>
          <a href="https://www.npmjs.com/org/opengrid-ui">npm ↗</a>
          <a href={repo + '/releases'}>{copy.github} Releases ↗</a>
          <a href={repo + '/tree/main/docs/specs'}>{copy.source} ↗</a>
        </div>
        <pre><code>{snippet}</code></pre>
      </section>
    </main>
    <footer className="frame site-footer">
      <a className="wordmark" href={repo} aria-label={copy.inert}>OpenGrid</a>
      <div><a href="./agent-skill.md">{copy.skill}</a><a href="./llms.txt">{copy.machine}</a><a href={repo + '/blob/main/LICENSE'}>{copy.license}</a></div>
    </footer>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
