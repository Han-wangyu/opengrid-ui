import type { WorkbookStyle } from './types';

export const xmlHeader = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const mainNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const officeNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const packageNS = 'http://schemas.openxmlformats.org/package/2006/relationships';

const escaped: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
export function xml(text: string): string {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"']/g, character => escaped[character]!);
}

function escapeCodeUnit(character: string) {
  return '_x' + character.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '_';
}

export function spreadsheetString(text: string, attribute = false): string {
  const value = text.replace(/_(?=x[\da-fA-F]{4}_)|[\u0000-\u0008\u000b-\u001f\ud800-\udfff\ufffe\uffff]/gu, escapeCodeUnit);
  return xml(attribute ? value.replace(/[\t\n]/g, escapeCodeUnit) : value);
}

export function decodeSpreadsheetString(text: string): string {
  return text.replace(/_x([\da-fA-F]{4})_/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
}

export function excelColumn(index: number): string {
  let text = '';
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    text = String.fromCharCode(65 + ((value - 1) % 26)) + text;
  }
  return text;
}

export function columnOffset(reference: string): number {
  let offset = 0;
  for (const char of reference.match(/^[A-Z]+/i)?.[0].toUpperCase() ?? '') offset = offset * 26 + char.charCodeAt(0) - 64;
  return Math.max(0, offset - 1);
}

function color(value: string): string {
  const hex = value.replace(/^#/, '');
  if (!/^(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) throw new Error('Use six or eight hexadecimal digits for a workbook color');
  return (hex.length === 6 ? 'FF' + hex : hex).toUpperCase();
}

export function styleXML(styles: readonly WorkbookStyle[]) {
  const formats: string[] = [];
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const base = '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>';
  const xfs = [base];
  for (const style of styles) {
    let numFmtId = 0;
    let fontId = 0;
    let fillId = 0;
    if (style.numberFormat) {
      numFmtId = 164 + formats.length;
      formats.push(`<numFmt numFmtId="${numFmtId}" formatCode="${xml(style.numberFormat)}"/>`);
    }
    if (style.bold || style.fontColor) {
      fontId = fonts.length;
      fonts.push(`<font><sz val="11"/><name val="Calibri"/>${style.bold ? '<b/>' : ''}${style.fontColor ? `<color rgb="${color(style.fontColor)}"/>` : ''}</font>`);
    }
    if (style.fillColor) {
      fillId = fills.length;
      fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="${color(style.fillColor)}"/><bgColor indexed="64"/></patternFill></fill>`);
    }
    const alignment = style.align ? `<alignment horizontal="${style.align}"/>` : '';
    xfs.push(`<xf xfId="0" borderId="0" fontId="${fontId}" fillId="${fillId}" numFmtId="${numFmtId}" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="${style.align ? 1 : 0}">${alignment}</xf>`);
  }
  return xmlHeader + `<styleSheet xmlns="${mainNS}">
    <numFmts count="${formats.length}">${formats.join('')}</numFmts>
    <fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>
    <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
