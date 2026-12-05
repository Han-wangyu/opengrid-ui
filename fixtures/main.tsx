import React from 'react';
import { Button, Message, Modal, Tooltip } from '@arco-design/web-react';
import { AntHost } from './antd-host';
import { ThemeFixtures } from './theme';
import { AntdCssVariablesFixture } from './antd-cssvars';
import { CrudFixtures } from './crud';
import { ControlledQueryFixture } from './controlled-query';
import { QueryStartupFixture } from './query-startup';
import { NestedSheetFixture, SheetFixture } from './sheet';
import { SchemaSheetFixture } from './schema-sheet';
import { EnterpriseFixture, FormulaChainFixture } from './enterprise';
import { LocalWorkerFixture } from './local-worker';
import { EngineScaleFixture } from './engine-scale';
import { ChartCellsFixture, ChartSelectionFixture } from './chart-cells';
import { SelectionSourceFixture } from './selection-source';
import { BoundedEditFixture } from './bounded-edit';
import { NativePivotFixture } from './native-pivot';
import { ColumnOrderFixture } from './column-order';
import { RowOrderFixture } from './row-order';
import { RowSelectionFixture } from './row-selection';
import { WideColumnsFixture } from './wide-columns';
import { KeyboardFocusFixture, KeyboardWindowFixture, MergedWindowFixture } from './merged-window';
import { FlatServerFixture, ServerTreeFixture } from './server-tree';
import { HostPageFixture } from './host-page';
import { ProColumnOrderFixture } from './pro-column-order';
import { PreferenceProfilesFixture } from './preference-profiles';
import { VirtualExportFixture, WorkbookExportFixture, WorkbookWriterFixture } from './workbook-export';
import { WorkerCheckpointFixture } from './worker-checkpoint';
import { ProGrid as ArcoGrid } from '@opengrid-ui/arco';
import { ProGrid as AntGrid } from '@opengrid-ui/antd';
import '@opengrid-ui/core/styles.css';
import '@opengrid-ui/pro/styles.css';
import '@arco-design/web-react/dist/css/arco.css';

const rows = [{ id: '1', name: 'Ada Lovelace' }];
const columns = [{ id: 'name', header: 'Name', value: (row: typeof rows[number]) => row.name }];

const basic = (
  <React.StrictMode>
    <ArcoGrid rows={rows} columns={columns} getRowId={row => row.id} label="Arco grid" />
    <Tooltip content="Arco Design tooltip"><Button>Arco tooltip</Button></Tooltip>
    <Button onClick={() => Message.info('Arco Design message')}>Arco message</Button>
    <Button onClick={() => Modal.info({ title: 'Arco Design modal' })}>Arco modal</Button>
    <AntHost>
      <AntGrid rows={rows} columns={columns} getRowId={row => row.id} label="Ant Design grid" />
    </AntHost>
    <ThemeFixtures />
  </React.StrictMode>
);

const flags = new URLSearchParams(location.search);
export const fixture = flags.has('column-order') ? <React.StrictMode><ColumnOrderFixture controlled={flags.get('column-order') === 'controlled'} /></React.StrictMode>
  : flags.has('row-order') ? <React.StrictMode><RowOrderFixture mode={flags.get('row-order')} /></React.StrictMode>
  : flags.has('row-selection') ? <React.StrictMode><RowSelectionFixture mode={flags.get('row-selection')} /></React.StrictMode>
  : flags.has('wide-columns') ? <React.StrictMode><WideColumnsFixture /></React.StrictMode>
  : flags.has('merged-window') ? <React.StrictMode><MergedWindowFixture scaled={flags.get('merged-window') === 'scaled'} /></React.StrictMode>
  : flags.has('keyboard-window') ? <KeyboardWindowFixture mode={flags.get('keyboard-window')} />
  : flags.has('keyboard-focus') ? <KeyboardFocusFixture delayed={flags.get('keyboard-focus') === 'delayed'}
    holdBulk={flags.get('keyboard-focus') === 'held'} />
  : flags.has('pro-column-order') ? <React.StrictMode><ProColumnOrderFixture controlled={flags.get('pro-column-order') === 'controlled'} /></React.StrictMode>
  : flags.has('preference-profiles') ? <React.StrictMode><PreferenceProfilesFixture /></React.StrictMode>
  : flags.has('workbook-export') ? <React.StrictMode><WorkbookExportFixture /></React.StrictMode>
  : flags.has('virtual-export') ? <VirtualExportFixture />
  : flags.has('workbook-writer') ? <WorkbookWriterFixture />
  : flags.has('worker-checkpoint') ? <React.StrictMode><WorkerCheckpointFixture /></React.StrictMode>
  : flags.has('server-flat') ? <FlatServerFixture selectable={flags.get('server-flat') === 'selectable'} />
  : flags.has('server-tree') ? <React.StrictMode><ServerTreeFixture /></React.StrictMode>
  : flags.has('host-page') ? <React.StrictMode><HostPageFixture switched={flags.get('host-page') === 'switch'} /></React.StrictMode>
  : flags.has('controlled-query') ? <React.StrictMode><ControlledQueryFixture antd={flags.get('controlled-query') === 'antd'} /></React.StrictMode>
  : flags.has('query-startup') ? <React.StrictMode><QueryStartupFixture antd={flags.get('query-startup') === 'antd'} /></React.StrictMode>
  : flags.has('antd-cssvars') ? <AntdCssVariablesFixture reversed={flags.has('reverse')} variables={flags.get('antd-cssvars') !== 'off'} />
  : flags.has('crud') ? <React.StrictMode><CrudFixtures scenario={flags.get('crud')} /></React.StrictMode>
  : flags.has('local-worker') ? <React.StrictMode><LocalWorkerFixture count={Number(flags.get('local-worker'))} /></React.StrictMode>
  : flags.has('engine-scale') ? <EngineScaleFixture volume={Number(flags.get('engine-scale'))} wasm={flags.get('backend') === 'wasm'} />
  : flags.has('chart-cells') ? <ChartCellsFixture />
  : flags.has('chart-selection') ? <ChartSelectionFixture mode={flags.get('chart-selection')} />
  : flags.has('selection-source') ? <SelectionSourceFixture mode={flags.get('selection-source')} />
  : flags.has('bounded-edit') ? <BoundedEditFixture mode={flags.get('bounded-edit')} />
  : flags.has('formula-chain') ? <FormulaChainFixture />
  : flags.has('native-pivot') ? <NativePivotFixture volume={Number(flags.get('native-pivot'))} acceleration={flags.get('pivot-backend') === 'js' ? 'js' : 'auto'} />
  : flags.has('nested-sheet') ? <NestedSheetFixture />
    : flags.has('schema-sheet') ? <SchemaSheetFixture ant={flags.get('schema-sheet') === 'ant'} />
      : flags.has('sheet') ? <SheetFixture /> : flags.has('enterprise') ? <EnterpriseFixture volume={Number(flags.get('volume'))} /> : basic;
