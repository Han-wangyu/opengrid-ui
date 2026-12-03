import React, { useCallback, useMemo, useRef } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridHandle } from '@opengrid-ui/core';
import { useServerTree } from '@opengrid-ui/plugin-pivot';
import type { BlockRequest, ServerQuery } from '@opengrid-ui/plugin-pivot';
import type { Language } from './locale';

const labels = {
  en: {
    title: 'Server accounts', account: 'Account', amount: 'Amount', east: 'East', west: 'West',
    coast: 'Coast', inland: 'Inland', loading: 'Loading groups…', error: 'Unable to load rows.',
    expand: 'Expand group', collapse: 'Collapse group', retry: 'Retry group', retryAll: 'Retry', last: 'Last row',
  },
  zh: {
    title: '服务端账户', account: '账户', amount: '金额', east: '东区', west: '西区',
    coast: '沿海', inland: '内陆', loading: '正在加载分组…', error: '数据加载失败。',
    expand: '展开分组', collapse: '折叠分组', retry: '重试分组', retryAll: '重试', last: '末行',
  },
};

interface Account {
  id: string;
  name: string;
  amount?: number;
  group?: 'east' | 'west' | 'coast' | 'inland';
}

const id = (row: Account) => row.id;
const group = (row: Account) => row.group;
const query: ServerQuery = { groups: ['region', 'segment'] };

export function ServerGroups({ language }: { language: Language }) {
  const text = labels[language];
  const columns = useMemo<GridColumn<Account>[]>(() => [
    { id: 'name', header: text.account, width: 235, pin: 'left', value: row => row.name },
    { id: 'amount', header: text.amount, width: 160, align: 'right', value: row => row.amount },
  ], [text]);
  const fetch = useCallback(async ({ groupPath, range: [start, end], signal }: BlockRequest) => {
    await new Promise(resolve => setTimeout(resolve, 120));
    signal.throwIfAborted();
    if (groupPath.length < 2) {
      const groups = groupPath.length === 0 ? ['east', 'west'] as const : ['coast', 'inland'] as const;
      const rows: Account[] = groups.slice(start, end).map(key => ({ id: key, name: text[key], group: key }));
      return { rows, total: groups.length };
    }
    const total = groupPath[1] === 'coast' ? 500_000 : 12;
    return {
      total,
      rows: Array.from({ length: Math.max(0, Math.min(total, end) - start) }, (_, index) => {
        const ordinal = start + index + 1;
        return { id: String(ordinal), name: text.account + ' ' + ordinal, amount: ordinal * 2 };
      }),
    };
  }, [text]);
  const { source, pending, error, retry } = useServerTree({ fetch, id, group, blockSize: 32 }, query);
  const handle = useRef<GridHandle<Account>>(null);

  return <>
    <div className="form-row">
      <button type="button" onClick={() => handle.current?.scrollToRow(source.length - 1)} disabled={pending || source.length === 0}>
        {text.last}
      </button>
      {pending && <span role="status">{text.loading}</span>}
      {error !== undefined && <span role="alert">{text.error} <button type="button" onClick={retry}>{text.retryAll}</button></span>}
    </div>
    <Grid label={text.title} columns={columns} getRowId={id} source={source} handle={handle} height={280} rowLabels={text} />
  </>;
}
