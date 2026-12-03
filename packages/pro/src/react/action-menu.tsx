import React, { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function ActionMenu({ label, children, closeVersion }: { label: string; children: ReactNode; closeVersion: number }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ target: Element; top: number; left: number }>();

  useEffect(() => { setOpen(undefined); }, [closeVersion]);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector('button')?.focus();
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && (menu.current?.contains(target) || trigger.current?.contains(target))) return;
      setOpen(undefined);
    };
    const onScroll = (event: Event) => {
      if (menu.current?.contains(event.target as Node | null)) return;
      setOpen(undefined);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" aria-expanded={open !== undefined} onClick={event => {
      if (open) { setOpen(undefined); return; }
      const anchor = event.currentTarget;
      const box = anchor.getBoundingClientRect();
      const target = anchor.closest('.og-theme') ?? anchor.closest('.og-pro');
      if (target) setOpen({ target, top: box.bottom + 4, left: Math.min(box.left, window.innerWidth - 166) });
    }}>{label}</button>
    {open && createPortal(
      <div ref={menu} className="og-pro og-popup og-cell-action-list" style={{ top: open.top, left: open.left }} onKeyDown={event => {
        if (event.key !== 'Escape') return;
        setOpen(undefined);
        trigger.current?.focus();
      }}>{children}</div>,
      open.target,
    )}
  </>;
}
