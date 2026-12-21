import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  children?: Def[];
  [key: string]: unknown;
}

interface Round63Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnDef(key: unknown): Def | null;
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-63 releases explicit-group padding one commit after transition', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round63Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const leaf = (colId: string) => ({ colId, width: 100 });
      const group = (headerName: string, children: unknown[], groupId?: string) => ({
        headerName, children, ...(groupId === undefined ? {} : { groupId }),
      });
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
      await update([group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e')]);
      await update([
        group('ExpG', [leaf('a'), leaf('e')], 'exp1'), group('AutoNew', [leaf('b')]),
      ]);
      const moved = ids();
      await update([
        group('ExpG', [leaf('a'), leaf('e')], 'exp1'),
        group('AutoNew', [leaf('b')]), group('AutoNew2', [leaf('c')]),
      ]);
      return { moved, next: ids() };
    });
    expect(result, side).toEqual({
      moved: { ExpG: 'exp1', AutoNew: '1' },
      next: { ExpG: 'exp1', AutoNew: '1', AutoNew2: '0' },
    });
  }
});

test('M7 round-63 distinguishes leaf deepening from global depth reduction', async ({ page }) => {
  for (const side of sides) {
    for (const scenario of ['deepenLeaf', 'reduceTree', 'growTree'] as const) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const result = await page.evaluate(async kind => {
        const api = (window as unknown as Round63Window).__api;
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
        if (kind === 'growTree') {
          await update([group('G1', [leaf('a'), leaf('b')]), leaf('e')]);
          await update([group('G1', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e')]);
          await update([
            group('G1', [group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')])]), leaf('e'),
          ]);
        } else {
          await update([group('Outer', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e')]);
          if (kind === 'deepenLeaf') {
            await update([group('Outer', [
              group('Inner', [leaf('a'), leaf('b')]), leaf('e'),
            ])]);
            await update([group('Outer', [
              group('Inner', [leaf('a'), leaf('b')]), group('InnerNew', [leaf('c')]), leaf('e'),
            ])]);
          } else {
            await update([group('Outer', [leaf('a'), leaf('b')]), leaf('e')]);
            await update([group('Outer', [leaf('a')]), group('NewB', [leaf('b')]), leaf('e')]);
          }
        }
        return ids();
      }, scenario);
      const expected = scenario === 'deepenLeaf'
        ? { Outer: '0', Inner: '1', InnerNew: '2' }
        : scenario === 'reduceTree'
          ? { Outer: '0', NewB: '2' }
          : { G1: '0', Inner: '1', InnerNew: '4' };
      expect(result, `${side} ${scenario}`).toEqual(expected);
    }
  }
});

test('M7 round-63 invalidates collided padding and counts empty-group depth', async ({ page }) => {
  for (const side of sides) {
    for (const scenario of ['claim2', 'claim3', 'empty'] as const) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const result = await page.evaluate(async kind => {
        const api = (window as unknown as Round63Window).__api;
        const wait = () => new Promise(resolve => setTimeout(resolve, 60));
        const leaf = (colId: string) => ({ colId, width: 100 });
        const group = (headerName: string, children: unknown[], groupId?: string) => ({
          headerName, children, ...(groupId === undefined ? {} : { groupId }),
        });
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
        if (kind === 'empty') {
          await update([group('Outer', [group('EmptyInner', [])]), leaf('e')]);
          await update([group('Outer', [
            group('EmptyInner', []), group('RealInner', [leaf('a')]),
          ]), leaf('e')]);
          return ids();
        }
        const claimed = kind === 'claim2' ? '2' : '3';
        const explicitName = kind === 'claim2' ? 'Exp2' : 'Exp3';
        const autoName = kind === 'claim2' ? 'Auto3' : 'AutoX';
        const nextName = kind === 'claim2' ? 'Auto4' : 'AutoY';
        await update([group('Outer', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e')]);
        await update([group('Outer', [
          group('Inner', [leaf('a')]),
          group(explicitName, [leaf('b')], claimed), group(autoName, [leaf('c')]),
        ]), leaf('e')]);
        const first = ids();
        await update([group('Outer', [
          group('Inner', [leaf('a')]),
          group(explicitName, [leaf('b')], claimed), group(autoName, [leaf('c')]),
          group(nextName, [leaf('d')]),
        ]), leaf('e')]);
        return { first, next: ids() };
      }, scenario);
      if (scenario === 'empty') {
        expect(result, `${side} ${scenario}`).toEqual({ Outer: '0', RealInner: '4' });
      } else {
        const autoId = scenario === 'claim2' ? '3' : '2';
        const explicitName = scenario === 'claim2' ? 'Exp2' : 'Exp3';
        const autoName = scenario === 'claim2' ? 'Auto3' : 'AutoX';
        const nextName = scenario === 'claim2' ? 'Auto4' : 'AutoY';
        expect(result, `${side} ${scenario}`).toEqual({
          first: { Outer: '0', Inner: '1', [explicitName]: scenario.slice(-1), [autoName]: autoId },
          next: {
            Outer: '0', Inner: '1', [explicitName]: scenario.slice(-1),
            [autoName]: autoId, [nextName]: '6',
          },
        });
      }
    }
  }
});

test('M7 round-63 clones repeated plain-object references independently', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round63Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const sharedDefault = { x: 1 };
      const sharedLeaf = { y: 2 };
      api.setGridOption('columnDefs', []);
      await wait();
      api.setGridOption('defaultColDef', {
        bag1: { p1: sharedDefault, p2: sharedDefault },
        bag2: { p1: sharedDefault, p2: sharedDefault },
      });
      api.setGridOption('columnDefs', [{
        colId: 'a', width: 120, bag1: { p3: sharedLeaf, p4: sharedLeaf },
      }]);
      await wait();
      const seed = api.getColumnDef('a')!;
      const projected = api.getColumnDefs()[0]!;
      const refs = (def: Def, bag: string, left: string, right: string) => {
        const value = def[bag] as Record<string, Record<string, unknown>>;
        return value[left] === value[right];
      };
      return {
        seedDefault: refs(seed, 'bag1', 'p1', 'p2'),
        seedLeaf: refs(seed, 'bag1', 'p3', 'p4'),
        seedBags: refs(seed, 'bag2', 'p1', 'p2'),
        projectedDefault: refs(projected, 'bag1', 'p1', 'p2'),
        projectedBags: refs(projected, 'bag2', 'p1', 'p2'),
      };
    });
    expect(result, side).toEqual({
      seedDefault: false, seedLeaf: false, seedBags: false,
      projectedDefault: false, projectedBags: false,
    });
  }
});
