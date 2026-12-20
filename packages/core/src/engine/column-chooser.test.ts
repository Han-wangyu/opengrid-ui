import { expect, it } from 'vitest';
import {
  allGroupIds,
  buildOgChooserRows,
  collectLeafIds,
  toggleAllVisibility,
  toggleExpansion,
  toggleGroupVisibility,
  toggleLeafVisibility,
  triState,
  type OgChooserNode,
  type OgChooserState,
} from './column-chooser';

const tree: OgChooserNode[] = [
  { id: 'id', label: 'Id' },
  {
    id: 'metrics', label: 'Metrics',
    children: [{ id: 'score', label: 'Score' }, { id: 'rank', label: 'Rank' }],
  },
  { id: 'city', label: 'City' },
];

const state = (overrides: Partial<OgChooserState> = {}): OgChooserState => ({
  hidden: new Set(),
  expanded: new Set(),
  search: '',
  ...overrides,
});

it('collects flat leaf ids and group ids in tree order', () => {
  expect(collectLeafIds(tree)).toEqual(['id', 'score', 'rank', 'city']);
  expect(allGroupIds(tree)).toEqual(['metrics']);
});

it('renders collapsed groups as single rows with group flags', () => {
  const rows = buildOgChooserRows(tree, state());
  expect(rows.map(row => row.id)).toEqual(['id', 'metrics', 'city']);
  const group = rows[1]!;
  expect(group.group).toBe(true);
  expect(group.expanded).toBe(false);
  expect(group.level).toBe(0);
  expect(group.checked).toBe(true);
  expect(group.indeterminate).toBe(false);
});

it('expands a group and indents leaf rows', () => {
  const rows = buildOgChooserRows(tree, state({ expanded: new Set(['metrics']) }));
  expect(rows.map(row => row.id)).toEqual(['id', 'metrics', 'score', 'rank', 'city']);
  expect(rows[2]!.level).toBe(1);
  expect(rows[2]!.group).toBe(false);
});

it('keeps an expanded ancestor and matching descendant in search results', () => {
  const rows = buildOgChooserRows(tree, state({
    search: 'sco', expanded: new Set(['metrics']),
  }));
  expect(rows.map(row => row.id)).toEqual(['metrics', 'score']);
  expect(rows[0]!.expanded).toBe(true);
});

it('does not expand a collapsed ancestor when only a descendant matches', () => {
  const rows = buildOgChooserRows(tree, state({ search: 'sco' }));
  expect(rows.map(row => row.id)).toEqual(['metrics']);
  expect(rows[0]!.expanded).toBe(false);
});

it('matches case-insensitively and returns zero rows on no match', () => {
  expect(buildOgChooserRows(tree, state({ search: 'CITY' })).map(r => r.id)).toEqual(['city']);
  expect(buildOgChooserRows(tree, state({ search: 'zzz' }))).toEqual([]);
});

it('keeps the entire subtree when an expanded group label itself matches the search', () => {
  const rows = buildOgChooserRows(tree, state({ search: 'metrics', expanded: new Set(['metrics']) }));
  expect(rows.map(row => row.id)).toEqual(['metrics', 'score', 'rank']);
  expect(rows.map(row => row.level)).toEqual([0, 1, 1]);
});

it('keeps a matching collapsed group collapsed instead of forcing it open', () => {
  const rows = buildOgChooserRows(tree, state({ search: 'metrics' }));
  expect(rows.map(row => row.id)).toEqual(['metrics']);
  expect(rows[0]!.expanded).toBe(false);
});

it('does not force open collapsed nested groups when an ancestor expands', () => {
  const nested: OgChooserNode[] = [{
    id: 'outer', label: 'Outer',
    children: [{
      id: 'inner', label: 'Inner',
      children: [{ id: 'leaf', label: 'Leaf' }],
    }],
  }];
  const rows = buildOgChooserRows(nested, state({ expanded: new Set(['outer']) }));
  expect(rows.map(row => row.id)).toEqual(['outer', 'inner']);
  expect(rows[1]!.expanded).toBe(false);
  const searched = buildOgChooserRows(nested, state({
    search: 'leaf', expanded: new Set(['outer']),
  }));
  expect(searched.map(row => row.id)).toEqual(['outer', 'inner']);
  const expanded = buildOgChooserRows(nested, state({
    search: 'leaf', expanded: new Set(['outer', 'inner']),
  }));
  expect(expanded.map(row => row.id)).toEqual(['outer', 'inner', 'leaf']);
});

it('computes tri-state and group indeterminate flags from the hidden set', () => {
  expect(triState(tree, new Set())).toBe('all');
  expect(triState(tree, new Set(collectLeafIds(tree)))).toBe('none');
  expect(triState(tree, new Set(['score']))).toBe('mixed');
  const rows = buildOgChooserRows(tree, state({ hidden: new Set(['score']), expanded: new Set(['metrics']) }));
  const group = rows.find(row => row.id === 'metrics')!;
  expect(group.checked).toBe(false);
  expect(group.indeterminate).toBe(true);
});

it('toggles leaf visibility without mutating the input set', () => {
  const hidden = new Set<string>();
  const next = toggleLeafVisibility(hidden, 'id', false);
  expect(next.has('id')).toBe(true);
  expect(hidden.size).toBe(0);
  expect(toggleLeafVisibility(next, 'id', true).has('id')).toBe(false);
});

it('group toggle hides all leaves then reveals them on the second pass', () => {
  const hidden = toggleGroupVisibility(tree, new Set(), 'metrics');
  expect([...hidden]).toEqual(['score', 'rank']);
  const revealed = toggleGroupVisibility(tree, hidden, 'metrics');
  expect(revealed.size).toBe(0);
});

it('mixed group toggle reveals every leaf under it (tri-state checkbox rule)', () => {
  const hidden = toggleGroupVisibility(tree, new Set(['score']), 'metrics');
  expect(hidden.size).toBe(0);
});

it('scopes group flags and toggles to matching leaves without touching unmatched state', () => {
  const hidden = new Set(['id', 'rank']);
  const rows = buildOgChooserRows(tree, state({
    hidden, search: 'sco', expanded: new Set(['metrics']),
  }));
  const group = rows.find(row => row.id === 'metrics')!;
  expect(group.checked).toBe(true);
  expect(group.indeterminate).toBe(false);

  const next = toggleGroupVisibility(tree, hidden, 'metrics', 'sco');
  expect([...next]).toEqual(['id', 'rank', 'score']);
  const revealed = toggleGroupVisibility(tree, next, 'metrics', 'sco');
  expect([...revealed]).toEqual(['id', 'rank']);
});

it('treats whitespace as a literal search with no matches', () => {
  expect(buildOgChooserRows(tree, state({ search: '   ' }))).toEqual([]);
  expect(triState(tree, new Set(), '   ')).toBe('none');
  const hidden = new Set(['rank']);
  expect(toggleGroupVisibility(tree, hidden, 'metrics', '   ')).toEqual(hidden);
});

it('select-all flips every leaf and mirrors the tri-state direction', () => {
  expect(toggleAllVisibility(tree, new Set()).size).toBe(4);
  const allHidden = new Set(collectLeafIds(tree));
  expect(toggleAllVisibility(tree, allHidden).size).toBe(0);
  // Mixed state resolves toward "all visible", matching the tri-state widget.
  expect(toggleAllVisibility(tree, new Set(['score'])).size).toBe(0);
});

it('limits select-all tri-state and toggles to search-matching leaves', () => {
  expect(triState(tree, new Set(), 'sco')).toBe('all');
  expect(triState(tree, new Set(['score']), 'sco')).toBe('none');
  expect(triState(tree, new Set(['score']), 'metrics')).toBe('mixed');

  const hidden = toggleAllVisibility(tree, new Set(), 'sco');
  expect([...hidden]).toEqual(['score']);
  const revealed = toggleAllVisibility(tree, hidden, 'sco');
  expect(revealed.size).toBe(0);

  const groupHidden = toggleAllVisibility(tree, new Set(), 'metrics');
  expect([...groupHidden]).toEqual(['score', 'rank']);
});

it('treats a matching group label as all leaves in its subtree', () => {
  expect(triState(tree, new Set(['score', 'rank']), 'metrics')).toBe('none');
  const next = toggleAllVisibility(tree, new Set(), 'METRICS');
  expect([...next]).toEqual(['score', 'rank']);
});

it('uses the whole subtree for nested groups reached by an ancestor match', () => {
  const nested: OgChooserNode[] = [{
    id: 'alpha', label: 'Alpha',
    children: [
      { id: 'one', label: 'One' },
      {
        id: 'beta', label: 'Beta',
        children: [
          { id: 'b1', label: 'Two' },
          { id: 'b2', label: 'AlphaLeaf' },
          {
            id: 'gamma', label: 'Gamma',
            children: [{ id: 'g1', label: 'Three' }, { id: 'g2', label: 'Four' }],
          },
        ],
      },
      {
        id: 'delta', label: 'Delta',
        children: [{ id: 'd1', label: 'Five' }, { id: 'd2', label: 'Six' }],
      },
    ],
  }];
  const expanded = new Set(['alpha', 'beta', 'gamma', 'delta']);
  const hidden = new Set(['b1', 'd1']);
  const rows = buildOgChooserRows(nested, state({ hidden, expanded, search: 'alpha' }));
  expect(rows.find(row => row.id === 'beta')).toMatchObject({ checked: false, indeterminate: true });
  expect(rows.find(row => row.id === 'gamma')).toMatchObject({ checked: true, indeterminate: false });
  expect(rows.find(row => row.id === 'delta')).toMatchObject({ checked: false, indeterminate: true });

  const deltaShown = toggleGroupVisibility(nested, hidden, 'delta', 'alpha');
  expect(deltaShown.has('d1')).toBe(false);
  expect(deltaShown.has('d2')).toBe(false);
  expect(deltaShown.has('b1')).toBe(true);
  const deltaHidden = toggleGroupVisibility(nested, deltaShown, 'delta', 'alpha');
  expect(deltaHidden.has('d1')).toBe(true);
  expect(deltaHidden.has('d2')).toBe(true);

  const betaShown = toggleGroupVisibility(nested, hidden, 'beta', 'alpha');
  for (const id of ['b1', 'b2', 'g1', 'g2']) expect(betaShown.has(id)).toBe(false);
  expect(betaShown.has('d1')).toBe(true);
});

it('keeps nested group toggles in ancestor-match scope at intermediate levels', () => {
  const nested: OgChooserNode[] = [{
    id: 'alpha', label: 'Alpha',
    children: [{
      id: 'beta', label: 'Beta',
      children: [{
        id: 'gamma', label: 'Gamma',
        children: [{ id: 'g1', label: 'Three' }, { id: 'g2', label: 'Four' }],
      }],
    }],
  }];
  const expanded = new Set(['alpha', 'beta', 'gamma']);
  const hidden = new Set(['g1']);
  const rows = buildOgChooserRows(nested, state({ hidden, expanded, search: 'beta' }));
  expect(rows.find(row => row.id === 'gamma')).toMatchObject({ checked: false, indeterminate: true });
  const shown = toggleGroupVisibility(nested, hidden, 'gamma', 'beta');
  expect(shown.size).toBe(0);
  const allHidden = new Set(['g1', 'g2']);
  const hiddenRows = buildOgChooserRows(nested, state({
    hidden: allHidden, expanded, search: 'beta',
  }));
  expect(hiddenRows.find(row => row.id === 'gamma')).toMatchObject({ checked: false, indeterminate: false });
  expect(toggleGroupVisibility(nested, allHidden, 'gamma', 'beta').size).toBe(0);
});

it('excludes visibility-locked leaves from group and select-all state and toggles', () => {
  const lockedTree: OgChooserNode[] = [
    {
      id: 'metrics', label: 'Metrics',
      children: [
        { id: 'score', label: 'Score', lockVisible: true },
        { id: 'rank', label: 'Rank' },
      ],
    },
    { id: 'city', label: 'City' },
  ];
  const rows = buildOgChooserRows(lockedTree, state({ expanded: new Set(['metrics']) }));
  expect(rows.find(row => row.id === 'score')).toMatchObject({
    checked: true, visibilityLocked: true,
  });
  expect(rows.find(row => row.id === 'rank')?.visibilityLocked).toBeUndefined();

  const hidden = new Set(['score']);
  expect(triState(lockedTree, hidden)).toBe('all');
  expect(buildOgChooserRows(lockedTree, state({
    hidden, expanded: new Set(['metrics']),
  })).find(row => row.id === 'metrics')).toMatchObject({
    checked: true, indeterminate: false,
  });

  const groupHidden = toggleGroupVisibility(lockedTree, new Set(), 'metrics');
  expect([...groupHidden]).toEqual(['rank']);
  expect(groupHidden.has('score')).toBe(false);
  const groupRevealed = toggleGroupVisibility(lockedTree, groupHidden, 'metrics');
  expect(groupRevealed.size).toBe(0);

  const allHidden = toggleAllVisibility(lockedTree, new Set());
  expect([...allHidden]).toEqual(['rank', 'city']);
  expect(triState(lockedTree, allHidden)).toBe('none');
  expect(toggleAllVisibility(lockedTree, allHidden).size).toBe(0);
});

it('treats a search with only locked matches as having no actionable leaves', () => {
  const lockedTree: OgChooserNode[] = [
    {
      id: 'metrics', label: 'Metrics',
      children: [
        { id: 'score', label: 'Score', lockVisible: true },
        { id: 'rank', label: 'Rank' },
      ],
    },
  ];
  expect(triState(lockedTree, new Set(), 'score')).toBe('none');
  const rows = buildOgChooserRows(lockedTree, state({ search: 'score', expanded: new Set(['metrics']) }));
  expect(rows.map(row => row.id)).toEqual(['metrics', 'score']);
  expect(rows[0]).toMatchObject({ checked: false, indeterminate: false });
  expect(rows[0]?.visibilityLocked).toBeUndefined();
  expect(toggleAllVisibility(lockedTree, new Set(), 'score').size).toBe(0);
  expect(toggleGroupVisibility(lockedTree, new Set(), 'metrics', 'score').size).toBe(0);

  const groupMatch = buildOgChooserRows(lockedTree, state({
    hidden: new Set(['rank']), expanded: new Set(['metrics']), search: 'metrics',
  }));
  expect(groupMatch.find(row => row.id === 'metrics')).toMatchObject({
    checked: false, indeterminate: false,
  });
  expect(groupMatch.find(row => row.id === 'metrics')?.visibilityLocked).toBeUndefined();
});

it('disables only groups whose full subtree has no actionable leaves', () => {
  const tree: OgChooserNode[] = [{
    id: 'locked', label: 'Locked',
    children: [{ id: 'score', label: 'Score', lockVisible: true }],
  }, { id: 'free', label: 'Free' }];
  const rows = buildOgChooserRows(tree, state({ expanded: new Set(['locked']) }));
  expect(rows.find(row => row.id === 'locked')).toMatchObject({
    checked: false, indeterminate: false, visibilityLocked: true,
  });
  expect(rows.find(row => row.id === 'free')?.visibilityLocked).toBeUndefined();
  expect(toggleGroupVisibility(tree, new Set(), 'locked').size).toBe(0);
});

it('excludes locked leaves through ancestor group-label search', () => {
  const tree: OgChooserNode[] = [{ id: 'outer', label: 'Outer', children: [{
    id: 'inner', label: 'Inner', children: [
      { id: 'locked', label: 'Locked', lockVisible: true },
      { id: 'free', label: 'Free' },
    ],
  }] }];
  const rows = buildOgChooserRows(tree, state({
    hidden: new Set(['locked']), expanded: new Set(['outer', 'inner']), search: 'outer',
  }));
  for (const id of ['outer', 'inner']) expect(rows.find(row => row.id === id))
    .toMatchObject({ checked: true, indeterminate: false });
});

it('expansion toggles are immutable set operations', () => {
  const expanded = new Set<string>();
  const next = toggleExpansion(expanded, 'metrics');
  expect(next.has('metrics')).toBe(true);
  expect(expanded.size).toBe(0);
  expect(toggleExpansion(next, 'metrics').size).toBe(0);
});
