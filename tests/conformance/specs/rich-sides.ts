import { test, type Page } from '@playwright/test';
import type { SideName } from './rich-driver';

export const SIDES: SideName[] = ['ref', 'og'];

export async function eachSide(
  page: Page,
  fn: (page: Page, side: SideName) => Promise<void>,
): Promise<void> {
  for (const side of SIDES) {
    await test.step(side, async () => {
      await fn(page, side);
    });
  }
}
