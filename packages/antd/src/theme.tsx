import React, { useContext, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ConfigProvider, theme, Tooltip } from 'antd';
import { GridEnvironmentProvider, localeFromHost, ProGrid as BaseGrid } from '@opengrid-ui/pro';
import type { GridLocale, GridTokens, ProGridProps, ThemeMode } from '@opengrid-ui/pro';

let nextThemeKey = 0;

interface ThemeProps {
  children: ReactNode;
  mode?: ThemeMode;
  locale?: GridLocale;
  tokens?: GridTokens;
}

function Scope({ children, locale, tokens, scope, getPopupContainer }: Pick<ThemeProps, 'children'> & {
  locale: GridLocale;
  tokens: GridTokens | undefined;
  scope: RefObject<HTMLDivElement>;
  getPopupContainer(node?: HTMLElement): HTMLElement;
}) {
  const { token } = theme.useToken();
  const style: GridTokens = {
    '--og-bg': token.colorBgContainer,
    '--og-header': token.colorFillQuaternary,
    '--og-text': token.colorText,
    '--og-border': token.colorBorderSecondary,
    '--og-hover': token.colorFillTertiary,
    '--og-primary': token.colorPrimary,
    '--og-radius': `${token.borderRadius}px`,
    '--og-font': `${token.fontSize}px/${token.lineHeight} ${token.fontFamily}`,
    ...tokens,
  };
  return <div className="og-theme" data-og-theme="antd" lang={locale} style={style} ref={scope}>
    <GridEnvironmentProvider value={{
      locale,
      tooltip: (content, trigger) => <Tooltip title={content} getPopupContainer={getPopupContainer}>{trigger}</Tooltip>,
    }}>{children}</GridEnvironmentProvider>
  </div>;
}

export function AntdGridTheme({ children, mode = 'host', locale, tokens }: ThemeProps) {
  const host = useContext(ConfigProvider.ConfigContext);
  const [themeKey] = useState(() => 'css-var-og-antd-' + ++nextThemeKey);
  const scope = useRef<HTMLDivElement>(null);
  const getPopupContainer = (node?: HTMLElement) => scope.current ?? node ?? document.body;
  const legacyCssVariables = React.version.startsWith('17.') && host.theme && 'cssVar' in host.theme && !!host.theme.cssVar;
  const scopedTheme = mode === 'host' ? (legacyCssVariables ? host.theme : undefined) : {
    algorithm: mode === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm,
    ...(legacyCssVariables && { cssVar: { key: themeKey } }),
  };
  return <ConfigProvider {...(scopedTheme && { theme: scopedTheme })} getPopupContainer={getPopupContainer}>
    <Scope locale={locale ?? localeFromHost(host.locale?.locale)} tokens={tokens} scope={scope}
      getPopupContainer={getPopupContainer}>{children}</Scope>
  </ConfigProvider>;
}

export function ProGrid<T>({ mode, gridLocale, tokens, ...props }: ProGridProps<T> & {
  mode?: ThemeMode; gridLocale?: GridLocale; tokens?: GridTokens;
}) {
  return <AntdGridTheme {...(mode && { mode })} {...(gridLocale && { locale: gridLocale })} {...(tokens && { tokens })}>
    <BaseGrid {...props} />
  </AntdGridTheme>;
}
