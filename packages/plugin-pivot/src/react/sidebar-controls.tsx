import React from 'react';
import type { MouseEvent } from 'react';

export function MoveButtons({ text, label, index, length, move }: {
  text: { moveUp: string; moveDown: string };
  label: string;
  index: number;
  length: number;
  move(edge: number): void;
}) {
  function onClick(event: MouseEvent<HTMLButtonElement>, disabled: boolean, edge: number) {
    if (disabled) return;
    const target = event.currentTarget;
    move(edge);
    requestAnimationFrame(() => {
      const root = target.ownerDocument;
      if (target.isConnected && root.activeElement === root.body) target.focus({ preventScroll: true });
    });
  }
  return <>
    <button type="button" aria-label={text.moveUp + ' ' + label} aria-disabled={index === 0}
      onClick={event => onClick(event, index === 0, index - 1)}>↑</button>
    <button type="button" aria-label={text.moveDown + ' ' + label} aria-disabled={index === length - 1}
      onClick={event => onClick(event, index === length - 1, index + 2)}>↓</button>
  </>;
}
