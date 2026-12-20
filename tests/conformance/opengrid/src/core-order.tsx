import React, { useEffect, useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';

interface OrderChange {
  next: string[];
  sourceId: string | undefined;
  target: string | undefined;
  side: 'before' | 'after' | undefined;
}

type Acceptance = 'reject' | 'sync';

interface CoreOrderWindow extends Window {
  __coreOrder?: {
    setOrder(order: string[]): void;
    setAcceptance(mode: Acceptance): void;
    changes(): OrderChange[];
    domOrder(): string[];
    announcement(): string;
  };
}

const columns = [
  { id: 'a', header: 'A', width: 120 },
  { id: 'b', header: 'B', width: 120 },
  { id: 'c', header: 'C', width: 120 },
];
const rows = [{ a: 1, b: 2, c: 3 }];

export function CoreOrderScenario() {
  const [order, setOrder] = useState(['a', 'b', 'c']);
  const changes = useRef<OrderChange[]>([]);
  const acceptance = useRef<Acceptance>('reject');

  useEffect(() => {
    const host = window as unknown as CoreOrderWindow;
    host.__coreOrder = {
      setOrder,
      setAcceptance: mode => { acceptance.current = mode; },
      changes: () => changes.current.slice(),
      domOrder: () => Array.from(document.querySelectorAll<HTMLElement>(
        '[data-og-col-id][role="columnheader"]:not([aria-colspan])',
      )).map(node => node.dataset.ogColId ?? ''),
      announcement: () => document.querySelector('[role="status"]')?.textContent ?? '',
    };
    return () => { delete host.__coreOrder; };
  }, []);

  return <Grid
    columns={columns}
    rows={rows}
    getRowId={row => row.a}
    height={240}
    columnReordering={{
      order,
      onOrderChange(next, sourceId, placement) {
        changes.current.push({
          next: [...next], sourceId, target: placement?.target, side: placement?.side,
        });
        if (acceptance.current === 'sync') setOrder([...next]);
      },
    }}
  />;
}
