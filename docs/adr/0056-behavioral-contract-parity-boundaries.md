# 0056. Behavioral-contract parity with a commercial grid reference

OpenGrid measures itself against a widely used commercial data grid. The goal is functional compatibility and measurable superiority, not source derivation. This record fixes the evidence layers and the hard boundaries so every later gap audit, differential test and benchmark has one rule to cite.

## Evidence layers

1. **Behavioral contracts.** Option names, API shapes, file formats and runtime behavior are extracted from the reference vendor's published documentation, the `.d.ts` declarations shipped in its public npm tarballs, and runtime observation of those same unmodified npm packages running in their built-in evaluation mode. Published type declarations are the intended consumer contract; observing evaluation-mode behavior in a local browser is the vendor-offered trial path.
2. **Independent implementation.** Every OpenGrid feature is written inside OpenGrid's own engine, query and plugin architecture. Contracts describe what the observable behavior must be; they never dictate code structure. No source file from the reference vendor's commercial edition is copied, translated or used as an implementation template.
3. **Permissively licensed code.** MIT- and BSD-licensed modules (including the reference vendor's community edition where its MIT terms apply) may be forked and modified, with attribution retained in the consuming package.

## Hard boundaries

- All project code stays MIT licensed, matching the workspace invariant. No license-key, license-validation or watermark machinery is introduced, referenced, shimmed or stubbed in any package, test harness or published artifact.
- A license-check-stripped build of the commercial edition exists elsewhere on the reference machine. OpenGrid tooling never imports, executes, bundles, benchmarks against or depends on it. The differential harness depends only on official, unmodified npm tarballs.
- Commercial-edition TypeScript sources are not read for implementation purposes. When a behavior is undocumented, the resolution order is public documentation, published declarations, experimentation against the evaluation package, and then an explicit product decision recorded in the gap audit.
- Product names, logos and trademarked theme names stay out of OpenGrid's package names, marketing copy and default theme identifiers. Internal audit documents may name the reference comparatively.

## Differential assertion levels

- **Conformance assertions** apply where a public wire or file format exists: CSV export bytes, SpreadsheetML/OOXML workbook parts, server request sequences and parameters, keyboard event traces, ARIA roles and documented DOM probe contracts. Equality here is protocol conformance, the same standard used by format and wire compatibility suites.
- **Superiority assertions** apply to performance, payload size, accessibility, locale coverage and feature breadth: measured against the evaluation package with recorded environments, and required to meet or exceed the recorded reference ratios.
- **Visual measurements.** Screenshot pixel diffs are a measurement instrument for layout structure, not a cloning target. OpenGrid keeps its own theme identity under `--og-*` scoping. A persistent pixel delta caused by an intentional theme decision is recorded as a deliberate divergence rather than erased by copying the reference appearance.
- The evaluation package's watermark and license console notices are the only sanctioned difference class, and only because no license key is entered in the harness.

## Process consequences

The gap audit maps every reference module and option to an OpenGrid spec and test or records a written reason for exclusion. The differential battery lives inside this repository's own `verify` system and writes JSON reports under `artifacts/verification/`. Each new milestone keeps `pnpm verify:quick` green and records actual measurements with their environment.
