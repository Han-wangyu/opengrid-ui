import { describe, expect, it } from 'vitest';
import { humanizeFieldName, resolveHeaderName } from './header-name';

describe('humanizeFieldName', () => {
  it.each([
    ['id', 'Id'],
    ['name', 'Name'],
    ['userName', 'User Name'],
    ['totalPriceUSD', 'Total Price USD'],
    ['URLValue', 'URL Value'],
    ['ABCDef', 'ABC Def'],
    ['fooBARBaz', 'Foo BAR Baz'],
    ['a11yLabel', 'A11y Label'],
    ['camel2Case', 'Camel2Case'],
    ['address1', 'Address1'],
    ['first_name', 'First_name'],
    ['with-dash', 'With-dash'],
    ['_leading', '_leading'],
    ['trailing_', 'Trailing_'],
    ['already Nice', 'Already Nice'],
    ['two  spaces', 'Two  Spaces'],
    ['HTML', 'HTML'],
    ['u', 'U'],
  ])('humanizes %s -> %s', (input, expected) => {
    expect(humanizeFieldName(input)).toBe(expected);
  });
});

describe('resolveHeaderName', () => {
  it('keeps an explicit headerName verbatim', () => {
    expect(resolveHeaderName({ headerName: 'Custom Name', field: 'customField' }))
      .toBe('Custom Name');
  });

  it('coerces a non-string headerName like the legacy String() fallback', () => {
    expect(resolveHeaderName({ headerName: 42, field: 'x' })).toBe('42');
  });

  it('humanizes the field when headerName is absent', () => {
    expect(resolveHeaderName({ field: 'userName' })).toBe('User Name');
  });

  it('renders an empty header when field is missing or blank, even with a colId', () => {
    expect(resolveHeaderName({})).toBe('');
    expect(resolveHeaderName({ field: '' })).toBe('');
    const colIdOnly = { colId: 'noField' };
    expect(resolveHeaderName(colIdOnly)).toBe('');
  });
});
