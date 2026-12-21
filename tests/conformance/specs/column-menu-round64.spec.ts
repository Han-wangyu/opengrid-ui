import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  children?: Def[];
}

interface Round64Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-64 keeps a flat low gap available after delayed root-leaf padding', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round64Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const leaf = (colId: string) => ({ colId, width: 100 });
      const group = (headerName: string, children: unknown[]) => ({ headerName, children });
      const update = async (defs: unknown[]) => {
        api.setGridOption('columnDefs', defs);
        await wait();
      };
      const ids = () => {
        const result: Record<string, string> = {};
        const visit = (defs: Def[]) => {
          for (const node of defs) {
            if (!node.children) continue;
            result[node.headerName ?? ''] = node.groupId ?? '';
            visit(node.children);
          }
        };
        visit(api.getColumnDefs());
        return result;
      };

      await update([]);
      await update([group('G0', [leaf('a')]), group('G1', [leaf('b')])]);
      await update([group('G1', [leaf('b')])]);
      await update([group('G1', [leaf('b')]), leaf('e')]);
      await update([group('G1', [leaf('b')]), group('New1', [leaf('c')]), leaf('e')]);
      const afterNew1 = ids();
      await update([
        group('G1', [leaf('b')]), group('New1', [leaf('c')]),
        group('New2', [leaf('d')]), leaf('e'),
      ]);
      return { afterNew1, afterNew2: ids() };
    });
    expect(result, side).toEqual({
      afterNew1: { G1: '1', New1: '0' },
      afterNew2: { G1: '1', New1: '0', New2: '3' },
    });
  }
});

test('M7 round-64 starts double-gap flat padding above the auto-group count', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round64Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const leaf = (colId: string) => ({ colId, width: 100 });
      const group = (headerName: string, children: unknown[]) => ({ headerName, children });
      const update = async (defs: unknown[]) => {
        api.setGridOption('columnDefs', defs);
        await wait();
      };
      const ids = () => {
        const result: Record<string, string> = {};
        const visit = (defs: Def[]) => {
          for (const node of defs) {
            if (!node.children) continue;
            result[node.headerName ?? ''] = node.groupId ?? '';
            visit(node.children);
          }
        };
        visit(api.getColumnDefs());
        return result;
      };

      await update([]);
      await update([
        group('G0', [leaf('a')]), group('G1', [leaf('b')]), group('G2', [leaf('c')]),
      ]);
      await update([group('G2', [leaf('c')]), leaf('e')]);
      await update([
        group('G2', [leaf('c')]), group('New1', [leaf('a')]),
        group('New2', [leaf('b')]), leaf('e'),
      ]);
      const step1 = ids();
      await update([
        group('G2', [leaf('c')]), group('New1', [leaf('a')]),
        group('New2', [leaf('b')]), group('New3', [leaf('d')]), leaf('e'),
      ]);
      return { step1, step2: ids() };
    });
    expect(result, side).toEqual({
      step1: { G2: '2', New1: '0', New2: '3' },
      step2: { G2: '2', New1: '0', New2: '3', New3: '4' },
    });
  }
});

test('M7 round-64 preserves nested low gaps across successive visible groups', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round64Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const leaf = (colId: string) => ({ colId, width: 100 });
      const group = (headerName: string, children: unknown[]) => ({ headerName, children });
      const update = async (defs: unknown[]) => {
        api.setGridOption('columnDefs', defs);
        await wait();
      };
      const ids = () => {
        const result: Record<string, string> = {};
        const visit = (defs: Def[]) => {
          for (const node of defs) {
            if (!node.children) continue;
            result[node.headerName ?? ''] = node.groupId ?? '';
            visit(node.children);
          }
        };
        visit(api.getColumnDefs());
        return result;
      };

      await update([]);
      await update([
        group('G0', [group('G1', [leaf('a')])]),
        group('G2', [group('G3', [leaf('b')])]),
      ]);
      await update([group('G2', [group('G3', [leaf('b')])]), leaf('e')]);
      await update([
        group('G2', [group('G3', [leaf('b')]), group('New1', [leaf('c')])]), leaf('e'),
      ]);
      const step1 = ids();
      await update([
        group('G2', [
          group('G3', [leaf('b')]), group('New1', [leaf('c')]), group('New2', [leaf('d')]),
        ]), leaf('e'),
      ]);
      const step2 = ids();
      await update([
        group('G2', [
          group('G3', [leaf('b')]), group('New1', [leaf('c')]),
          group('New2', [leaf('d')]), group('New3', [leaf('f')]),
        ]), leaf('e'),
      ]);
      return { step1, step2, step3: ids() };
    });
    expect(result, side).toEqual({
      step1: { G2: '2', G3: '3', New1: '0' },
      step2: { G2: '2', G3: '3', New1: '0', New2: '1' },
      step3: { G2: '2', G3: '3', New1: '0', New2: '1', New3: '6' },
    });
  }
});
