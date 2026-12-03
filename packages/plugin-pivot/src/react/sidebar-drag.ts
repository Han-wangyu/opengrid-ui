import { useRef, useState } from 'react';
import type { DragEvent } from 'react';

export function useSidebarDrag<T>(copy = (_item: T) => false) {
  const current = useRef<T | undefined>(undefined);
  const [target, setTarget] = useState<string>();

  function end() {
    current.current = undefined;
    setTarget(undefined);
  }

  return {
    start(item: T) {
      return {
        draggable: true,
        onDragStart(event: DragEvent) {
          current.current = item;
          event.dataTransfer.effectAllowed = copy(item) ? 'copy' : 'move';
          event.dataTransfer.setData('text/x-opengrid-sidebar', 'field');
        },
        onDragEnd: end,
      };
    },
    drop(id: string, action: (item: T, after: boolean) => void) {
      return {
        'data-og-drop-target': target === id || undefined,
        onDragOver(event: DragEvent<HTMLElement>) {
          if (current.current === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = copy(current.current) ? 'copy' : 'move';
          setTarget(id);
        },
        onDragLeave(event: DragEvent<HTMLElement>) {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            setTarget(active => active === id ? undefined : active);
          }
        },
        onDrop(event: DragEvent<HTMLElement>) {
          const item = current.current;
          if (item === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          end();
          action(item, event.clientY >= rect.top + rect.height / 2);
        },
      };
    },
  };
}
