import React, { useState } from 'react';
import { Button, ConfigProvider } from 'antd';
import { AntdGridTheme } from '@opengrid-ui/antd';
import { Grid } from '@opengrid-ui/core';
import { useGridEnvironment } from '@opengrid-ui/pro';

const rows = [{ id: 'seed', name: 'Fixture row' }];
const columns = [{ id: 'name', header: 'Record', value: (row: typeof rows[number]) => row.name }];
const getId = (row: typeof rows[number]) => row.id;
const hostTokens = { token: { colorPrimary: '#2f648f' } };
const variableTheme = { ...hostTokens, cssVar: { key: 'css-var-fixture-host', prefix: 'fixture' } };

function NativeControl({ label }: { label: string }) {
  const { tooltip } = useGridEnvironment();
  const button = <Button>{label} button</Button>;
  return tooltip?.(label + ' tooltip', button) ?? button;
}

export function AntdCssVariablesFixture({ reversed, variables }: { reversed: boolean; variables: boolean }) {
  const [toggle, setToggle] = useState(false);
  const modes = reversed ? ['dark', 'light'] as const : ['light', 'dark'] as const;
  return <ConfigProvider theme={variables ? variableTheme : hostTokens}>
    <button type="button" onClick={() => setToggle(value => !value)}>Toggle light grid theme</button>
    {modes.map(mode => <section key={mode} aria-label={mode}>
      <AntdGridTheme mode={mode === 'light' && toggle ? 'dark' : mode} locale={mode === 'light' ? 'en-US' : 'zh-CN'}>
        <NativeControl label={mode} />
        <Grid rows={rows} columns={columns} getRowId={getId} label={mode + ' grid'} />
      </AntdGridTheme>
    </section>)}
    <section aria-label="inherited">
      <AntdGridTheme><NativeControl label="host" /></AntdGridTheme>
    </section>
  </ConfigProvider>;
}
