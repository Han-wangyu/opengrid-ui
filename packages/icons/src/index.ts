import React from 'react';

export type IconName = 'refresh' | 'columns' | 'expand' | 'download' | 'close' | 'search';

const paths: Record<IconName, string> = {
  refresh: 'M20 11a8 8 0 1 0-2 6m2-11v5h-5',
  columns: 'M4 5h16v14H4zm8 0v14',
  expand: 'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
  download: 'M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4',
  close: 'm6 6 12 12M6 18 18 6',
  search: 'M15 15l5 5m-3-9a6 6 0 1 1-12 0 6 6 0 0 1 12 0',
};

export function Icon({ name }: { name: IconName }) {
  return React.createElement('svg', {
    width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round',
    strokeLinejoin: 'round', 'aria-hidden': true,
  }, React.createElement('path', { d: paths[name] }));
}
