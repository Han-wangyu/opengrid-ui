import React from 'react';
import type { Pagination } from '../query/contract';
import type { ProMessages } from './locale';

export function Pager({ pagination, total, change, messages }: {
  pagination: Pagination; total: number; change(pagination: Pagination): void; messages: ProMessages;
}) {
  const { page, pageSize } = pagination;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const sizes = [...new Set([10, 20, 50, 100, pageSize])].sort((left, right) => left - right);
  return <nav className="og-pro-pager" aria-label={messages.page}>
    <span>{total} {messages.total}</span>
    <button type="button" aria-label={messages.prev} disabled={page <= 1} onClick={() => change({ page: page - 1, pageSize })}>‹</button>
    <span>{messages.page} {page} {messages.of} {pages}</span>
    <button type="button" aria-label={messages.next} disabled={page >= pages} onClick={() => change({ page: page + 1, pageSize })}>›</button>
    <label>{messages.pageSize}<select value={pageSize} onChange={event => change({ page: 1, pageSize: Number(event.currentTarget.value) })}>
      {sizes.map(size => <option key={size} value={size}>{size}</option>)}
    </select></label>
  </nav>;
}
