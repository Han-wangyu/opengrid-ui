import type { Page } from '@playwright/test';

export interface RichWindow {
  __api?: { startEditingCell(target: Record<string, unknown>): unknown };
  __events?: unknown[];
  __resetEvents?: () => void;
  __valuesCalls?: Record<string, unknown>[];
  __asyncCalls?: { scalars: Record<string, unknown>; keys: string[]; at: number }[];
  __degradedCalls?: { keys: string[]; at: number }[];
  __rejectCalls?: { scalars: Record<string, unknown>; at: number }[];
  __throwCalls?: { at: number }[];
  __nullAsyncCalls?: { at: number }[];
  __throwDegradedCalls?: number;
  __edgeCalls?: Record<string, number>;
  __richReady?: boolean;
}

// v37's params bean carries circular context (context.beans); keep every key
// so the param dialect stays observable, but replace unserializable values
// with a type marker instead of cloning the bean node-side.
export async function valuesCalls(page: Page): Promise<Record<string, unknown>[]> {
  return page.evaluate(() => {
    const calls = (window as unknown as RichWindow).__valuesCalls ?? [];
    return calls.map((call) => {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(call)) {
        try {
          const value = call[key];
          JSON.stringify(value);
          out[key] = value;
        } catch {
          out[key] = `[unserializable: ${typeof call[key]}]`;
        }
      }
      return out;
    });
  });
}

export async function asyncCalls(page: Page): Promise<
  { scalars: Record<string, unknown>; keys: string[]; at: number }[]
> {
  return page.evaluate(() => {
    const calls = (window as unknown as RichWindow).__asyncCalls ?? [];
    return JSON.parse(JSON.stringify(calls));
  });
}

export async function degradedCalls(page: Page): Promise<{ keys: string[]; at: number }[]> {
  return page.evaluate(() => {
    const calls = (window as unknown as RichWindow).__degradedCalls ?? [];
    return JSON.parse(JSON.stringify(calls));
  });
}

export async function rejectCalls(page: Page): Promise<
  { scalars: Record<string, unknown>; at: number }[]
> {
  return page.evaluate(() => {
    const calls = (window as unknown as RichWindow).__rejectCalls ?? [];
    return JSON.parse(JSON.stringify(calls));
  });
}

export async function throwCalls(page: Page): Promise<{ at: number }[]> {
  return page.evaluate(() => {
    const calls = (window as unknown as RichWindow).__throwCalls ?? [];
    return JSON.parse(JSON.stringify(calls));
  });
}

export async function nullAsyncCalls(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as RichWindow).__nullAsyncCalls?.length ?? 0,
  );
}

export async function throwDegradedCalls(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as RichWindow).__throwDegradedCalls ?? 0,
  );
}

export async function edgeCalls(page: Page, colId: string): Promise<number> {
  return page.evaluate(
    (key) => (window as unknown as RichWindow).__edgeCalls?.[key] ?? 0,
    colId,
  );
}
