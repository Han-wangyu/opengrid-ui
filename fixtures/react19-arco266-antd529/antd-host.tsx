import React from 'react';
import type { ReactNode } from 'react';
import { App, ConfigProvider, Tooltip } from 'antd';

function Controls() {
  const { message, modal } = App.useApp();
  return (
    <div>
      <Tooltip title="Ant Design tooltip"><button>Ant tooltip</button></Tooltip>
      <button onClick={() => { void message.info('Ant Design message'); }}>Ant message</button>
      <button onClick={() => modal.info({ title: 'Ant Design modal' })}>Ant modal</button>
    </div>
  );
}

export function AntHost({ children }: { children: ReactNode }) {
  return <ConfigProvider><App>{children}<Controls /></App></ConfigProvider>;
}
