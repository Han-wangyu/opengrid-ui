import React, { createContext, useContext } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';

export type GridLocale = 'en-US' | 'zh-CN';
export type ThemeMode = 'host' | 'light' | 'dark';
export type GridTokens = CSSProperties & Partial<Record<`--og-${string}`, string | number>>;

export interface GridEnvironment {
  locale: GridLocale;
  tooltip?(content: ReactNode, trigger: ReactElement): ReactElement;
}

const context = createContext<GridEnvironment>({ locale: 'en-US' });
export const GridEnvironmentProvider = context.Provider;
export const useGridEnvironment = () => useContext(context);

export const localeFromHost = (locale?: string): GridLocale => locale?.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US';
