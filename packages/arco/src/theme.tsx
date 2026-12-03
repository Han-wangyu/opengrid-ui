import React, { useContext, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ConfigProvider, Tooltip } from '@arco-design/web-react';
import { GridEnvironmentProvider, localeFromHost, ProGrid as BaseGrid } from '@opengrid-ui/pro';
import type { GridLocale, GridTokens, ProGridProps, ThemeMode } from '@opengrid-ui/pro';

const bridge: GridTokens = {
  '--og-bg': 'var(--color-bg-2, #fff)',
  '--og-header': 'var(--color-fill-1, #f2f3f5)',
  '--og-text': 'var(--color-text-1, #1d2129)',
  '--og-border': 'var(--color-border-2, #e5e6eb)',
  '--og-hover': 'var(--color-fill-1, #f2f3f5)',
  '--og-primary': 'rgb(var(--primary-6, 22, 93, 255))',
  '--og-radius': 'var(--border-radius-medium, 4px)',
};
const palettes = {
  light: { '--color-bg-2': '#fff', '--color-fill-1': '#f2f3f5', '--color-border-2': '#e5e6eb', '--color-text-1': '#1d2129' },
  dark: { '--color-bg-2': '#232324', '--color-fill-1': '#303033', '--color-border-2': '#484849', '--color-text-1': '#f6f6f6' },
};

interface ThemeProps {
  children: ReactNode;
  mode?: ThemeMode;
  locale?: GridLocale;
  tokens?: GridTokens;
}

export function ArcoGridTheme({ children, mode = 'host', locale, tokens }: ThemeProps) {
  const host = useContext(ConfigProvider.ConfigContext);
  const scope = useRef<HTMLDivElement>(null);
  const getPopupContainer = (node: HTMLElement) => scope.current ?? node;
  const activeLocale = locale ?? localeFromHost(host.locale?.locale);
  const style = { ...bridge, ...(mode === 'host' ? {} : palettes[mode]), ...tokens } as CSSProperties;
  return <div className="og-theme" data-og-theme="arco" lang={activeLocale} style={style} ref={scope}>
    <ConfigProvider getPopupContainer={getPopupContainer}>
      <GridEnvironmentProvider value={{
        locale: activeLocale,
        tooltip: (content, trigger) => <Tooltip content={content} getPopupContainer={getPopupContainer}>{trigger}</Tooltip>,
      }}>{children}</GridEnvironmentProvider>
    </ConfigProvider>
  </div>;
}

export function ProGrid<T>({ mode, gridLocale, tokens, ...props }: ProGridProps<T> & {
  mode?: ThemeMode; gridLocale?: GridLocale; tokens?: GridTokens;
}) {
  return <ArcoGridTheme {...(mode && { mode })} {...(gridLocale && { locale: gridLocale })} {...(tokens && { tokens })}>
    <BaseGrid {...props} />
  </ArcoGridTheme>;
}
