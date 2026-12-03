import React from 'react';
import type { ReactNode } from 'react';
import { ConfigProvider, Modal, message, Tooltip } from 'antd';

function Controls() {
  const [messages, messageHolder] = message.useMessage();
  const [modal, modalHolder] = Modal.useModal();
  return (
    <div>
      {messageHolder}
      {modalHolder}
      <Tooltip title="Ant Design tooltip"><button>Ant tooltip</button></Tooltip>
      <button onClick={() => { void messages.info('Ant Design message'); }}>Ant message</button>
      <button onClick={() => modal.info({ title: 'Ant Design modal' })}>Ant modal</button>
    </div>
  );
}

export function AntHost({ children }: { children: ReactNode }) {
  return <ConfigProvider>{children}<Controls /></ConfigProvider>;
}
