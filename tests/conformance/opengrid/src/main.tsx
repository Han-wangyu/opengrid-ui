import React from 'react';
import { createRoot } from 'react-dom/client';
import '@opengrid-ui/core/styles.css';
import '@opengrid-ui/pro/styles.css';
import '@opengrid-ui/plugin-pivot/styles.css';
import { CsvScenario } from './csv';
import { SsrmScenario } from './ssrm';
import { KeyboardScenario } from './keyboard';
import { FindScenario } from './find';
import { RowNumbersScenario } from './row-numbers';
import { BatchEditScenario } from './batch-edit';
import { RichSelectScenario } from './rich-select';
import { FullRowScenario } from './full-row';
import { ColumnMenuScenario } from './column-menu';
import { CoreOrderScenario } from './core-order';

function mount() {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root mount point');
  const scenario = window.location.hash.replace(/^#\/?/, '') || 'csv';
  const session = new URLSearchParams(window.location.search).get('session') ?? 'opengrid-default';
  createRoot(root).render(
    <React.StrictMode>
      {scenario === 'csv' && <CsvScenario />}
      {scenario === 'ssrm' && <SsrmScenario session={session} />}
      {scenario === 'keyboard' && <KeyboardScenario />}
      {scenario === 'find' && <FindScenario />}
      {scenario === 'row-numbers' && <RowNumbersScenario />}
      {scenario === 'batch-edit' && <BatchEditScenario />}
      {scenario === 'rich-select' && <RichSelectScenario />}
      {scenario === 'full-row' && <FullRowScenario />}
      {scenario === 'column-menu' && <ColumnMenuScenario />}
      {scenario === 'core-order' && <CoreOrderScenario />}
    </React.StrictMode>,
  );
}

mount();
