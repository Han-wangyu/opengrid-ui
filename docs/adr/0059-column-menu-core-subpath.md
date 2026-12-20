# 0059. Host the column-menu feature behind subpath entries (Core and compat)

The column-menu-and-chooser feature (popup menu, column chooser, column
state store, header menu seam) lands roughly 10.9 kB of minified gzip across
the two packages, while the fixed ceilings leave under 3.5 kB of combined
headroom (Core 45 kB, compat 10 kB; the compat ceiling is fixed and must
never be raised, see ADR 0058). Micro-trims cannot close a gap that large.

## Decision

The feature's runtime is split across three published subpath entries
rather than either package's measured main entry:

1. `@opengrid-ui/core/column-menu` (`src/column-menu/`, built to
   `dist/column-menu/index.js`): the framework-free token and chooser
   engines stay in the main engine barrel; the React popups, popup
   controller, generic column state store, projection, measurement and menu
   assembly live behind this Core subpath, mirroring the existing
   `./engine` and `./worker-host` pattern.
2. `@opengrid-ui/compat/column-menu`: the compat dialect — seed mapping,
   v37 event-name/payload translation, option callback accessors, the menu
   harness and the column API method bag. The main compat entry imports it
   as an external package subpath.
3. `@opengrid-ui/compat/react-host`: the React presenter and mount layer
   (`CompatGrid`, `mountClientGrid`, `mountLegacyGrid` and their mount
   types), moved wholesale out of `src/react/`. The main compat entry
   imports only `mountClientGrid` from this subpath; the API surface of the
   package is unchanged.

esbuild's `packages: 'external'` keeps bare package imports out of the
compat bundle, and a dedicated `selfSubpathExternal` onResolve plugin in
`scripts/build-package.mjs` (filter `^@opengrid-ui/compat/`, applied only to
the compat build) externalizes every `@opengrid-ui/compat/*` self-subpath
the same way, so both compat subpaths sit outside the measured main entry.

The subpaths are framework-agnostic in vocabulary: all exported symbols keep
`og-` names, event names emitted by the generic store are neutral
(`visible`/`moved`/`resized`/...), and the dialect event names plus v37
payload shaping remain in compat. No upstream identifiers, bean names or
source-derived code cross the boundary; the layout is a clean-room
relocation of OpenGrid's own implementation, not a port.

## Why subpaths instead of the main entries

ADR 0058's relocation rule assumes Core headroom; this feature exhausts it.
Size-limit measures each entry independently and the repository already
ships framework-free code as separate entries (`./engine`,
`./worker-host`), so a feature subpath is the established distribution
shape for code not every consumer needs. Main-entry consumers that never
mount a compat grid pay nothing for the popups; compat grids load the
subpaths through static imports, preserving every synchronous v37 contract
(no dynamic import, no async popup open).

### Why the React presenter needed its own compat subpath

After the Core subpath and the compat dialect subpath were extracted, the
measured compat main entry still landed at 10,150 gzip — 150 bytes over the
fixed 10 kB ceiling. Property-level micro-trims (shorter bridge field
names, positional harness install, removing a runtime grid-api import,
reverting an untested option passthrough) bottomed out at roughly 10,081
gzip with ledger activation still pending, which would add more. Renames
alone cannot close a gap that structural relocation created.

The presenter layer (`compat-grid.tsx` plus the three mount modules) is
framework-coupled code that only the mount path executes; it is the same
category of code the existing `./react17` entry already isolates to keep
`react-dom/client` out of the legacy bundle. Moving the whole layer into
`@opengrid-ui/compat/react-host` removed its entire body from the measured
main entry for the cost of one external import specifier: the main entry
dropped from 10,150 to 7,954 gzip, leaving 2,046 bytes of headroom for the
remaining ledger work, with no limit change. The new entry is built and
published but not size-bounded, exactly like `./react17`.

### The react17 relative-import rule

The react17 entry must continue to bundle the legacy presenter while never
statically referencing `react-dom/client` (asserted by
`scripts/verify/compat-dist-smoke.mjs`). It therefore imports
`mountLegacyGrid` via the relative path `../react-host/mount-legacy`, not
via the `@opengrid-ui/compat/react-host` barrel: the barrel also re-exports
the client mount, which would pull `react-dom/client` into the legacy
bundle and defeat the entry's reason for existing. Type-only imports of the
shared mount types may still use the subpath specifier because types are
erased.

## Consequences

Core's main entry stays below 45 kB gzip and compat below 10 kB gzip with
no limit changes. Each package gains exports-map entries, `typesVersions`
entries and build entries, wired through tsconfig `paths` (with `baseUrl`)
and the ordered vitest `resolve.alias` list (longer subpath keys before the
bare package key). The isolated-npm-pack gate type-checks the new subpaths
on React 17/18/19 hosts through `fixtures/package-exports.mts`. Feature
unit tests move with the code: engine tests in
`packages/core/src/column-menu/`, dialect and presenter tests in the
matching compat subpath directories; harness tests that import moved
modules use relative paths into `src/react-host/`.
