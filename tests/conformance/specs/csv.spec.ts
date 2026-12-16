import { expect, test } from '@playwright/test';
// @ts-expect-error shared framework-free fixture, no type declarations
import { csvRows, csvColumns } from '../shared/dataset.mjs';

// Scope of this gate: serializer-level conformance between AG Grid's
// api.getDataAsCsv() and OpenGrid's snapshotCSV() on identical input. Both run
// with raw values (OpenGrid passes formulaGuard:false to match AG Grid's
// no-guard output), neither emits a BOM here — the UTF-8 BOM belongs to
// OpenGrid's downloadCSV file path only, which is covered by unit tests.

// Minimal RFC 4180 reader: quoted fields may themselves contain commas,
// doubled quotes and CRLF/LF breaks, so line splitting alone cannot parse.
function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; }
        else quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
      i += 1;
    } else {
      field += ch;
    }
  }
  record.push(field);
  records.push(record);
  return records;
}

test.describe('M6 CSV wire conformance', () => {
  test('OpenGrid snapshotCSV bytes match AG Grid getDataAsCsv on the same fixture', async ({ page }) => {
    await page.goto('/reference/csv.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    const reference = await page.locator('[data-ref-csv]').textContent();

    await page.goto('/opengrid/#/csv');
    const openGridOutput = page.locator('[data-og-csv]');
    await expect(openGridOutput).not.toHaveText('');
    const openGrid = await openGridOutput.textContent();

    expect(openGrid, `CSV byte mismatch\nreference=${JSON.stringify(reference)}\nopengrid=${JSON.stringify(openGrid)}`)
      .toBe(reference);
  });

  test('serialized output keeps RFC 4180 structure and raw values', async ({ page }) => {
    await page.goto('/opengrid/#/csv');
    const openGridOutput = page.locator('[data-og-csv]');
    await expect(openGridOutput).not.toHaveText('');
    const openGrid = await openGridOutput.textContent();
    expect(openGrid).toBeTruthy();
    const csv = openGrid as string;

    expect(csv.startsWith('﻿')).toBe(false);
    expect(csv.endsWith('\r\n')).toBe(false);

    const records = parseCsv(csv);
    expect(records).toHaveLength(csvRows.length + 1);
    expect(records[0]).toEqual(csvColumns.map((column: { headerName: string }) => column.headerName));
    for (const record of records) expect(record).toHaveLength(csvColumns.length);

    // Every raw value round-trips verbatim through quoted fields.
    const byId = new Map(records.slice(1).map(record => [Number(record[0]), record]));
    expect(byId.get(5)).toEqual(['5', 'Tab\tIn Name', 'semi;colon', ' padded ', '+2']);
    expect(byId.get(6)).toEqual(['6', 'Carriage\rReturn', ' leading space', '', '=tab\tend']);
    expect(byId.get(1)?.[4]).toBe('=1+2');
    expect(byId.get(2)?.[4]).toBe('@someone');
    expect(byId.get(3)?.[4]).toBe('-5');
  });
});
