import React from 'react';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';

const font = { '--og-font': '14px/1.45 Inter, sans-serif' };
import { ArcoGridTheme, ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { AntdGridTheme, ProGrid as AntGrid } from '@opengrid-ui/antd';
import { useGridEnvironment } from '@opengrid-ui/pro';

function Probe() {
  const theme = useGridEnvironment();
  return theme.tooltip?.('Scoped tooltip', <button type="button">Portal probe</button>) ?? null;
}

const data = [
  { id: '1', name: 'Adelaide', issue: 'Design review' },
  { id: '2', name: 'Copenhagen', issue: 'Compatibility check' },
];
const columns = [
  { id: 'name', header: 'Location', width: 180, value: (row: typeof data[number]) => row.name },
  { id: 'issue', header: 'Work item', width: 220, value: (row: typeof data[number]) => row.issue },
];
const getRowId = (row: typeof data[number]) => row.id;

export function ThemeFixtures() {
  return <div style={{ display: 'grid', gridTemplateColumns: '400px 400px', gap: 12, paddingTop: 16 }}>
    {(['light', 'dark'] as const).map(mode => <React.Fragment key={mode}>
      <section aria-label={`Arco ${mode}`}>
        <ArcoGrid rows={data} columns={columns} getRowId={getRowId} mode={mode} tokens={font} gridLocale="zh-CN" label={`Arco ${mode} grid`} />
        <ArcoGridTheme mode={mode} locale="zh-CN"><Probe /></ArcoGridTheme>
      </section>
      <section aria-label={`Ant Design ${mode}`}>
        <AntGrid rows={data} columns={columns} getRowId={getRowId} mode={mode} tokens={font} gridLocale="en-US" label={`Ant Design ${mode} grid`} />
        <AntdGridTheme mode={mode} locale="en-US"><Probe /></AntdGridTheme>
      </section>
    </React.Fragment>)}
  </div>;
}
