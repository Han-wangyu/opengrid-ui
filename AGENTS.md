# Working on OpenGrid

Read this file, [STATUS.md](docs/progress/STATUS.md), and the relevant [package contract](docs/specs/) before editing. Select one or two tasks from [MILESTONES.yaml](docs/progress/MILESTONES.yaml). The [architecture](docs/ARCHITECTURE.md) records product requirements and accepted decisions.

## Invariants

- Keep grids browser-first and framework-free algorithms and state machines physically separate from React bindings. Pure Core logic lives in `src/engine/`; Pro query logic lives in `src/query/`.
- TypeScript is strict with exact optional properties. All published declarations must parse and work in the TypeScript 4.9 fixture.
- Keep each business source file within 350 lines. Preserve the dependency graph of Core and Icons → Pro → adapters. The arrow denotes a dependency flowing toward its consumers. Plugins use Core contracts and never depend on Pro or adapters.
- Keep React and host design systems as peers. Core depends on TanStack Table Core for column semantics while the view engine owns the large-row path.
- Scope styles under each grid using `--og-*` variables. Mount overlays in their grid's theme scope. Use ARIA and versioned `data-og-*` probes without exposing row payloads in DOM attributes.
- Keep public source and dependencies independent of private company systems. All project code is MIT licensed. Published dependencies must pass the permissive-license gate.
- Run the relevant verification command before marking tasks complete. Report actual measurements with their environment and record incomplete evidence as pending.

## Verification and handoff

Run `pnpm verify:quick` for local feedback, `pnpm verify:matrix` for packed-host compatibility, `pnpm verify:e2e` for browser behavior, and `pnpm verify:bench` for performance. Use `pnpm verify:scale` to time sorting and filtering up to five million rows in packed Workers. Milestone checks are `pnpm verify:m0` through `pnpm verify:m5`. Each command writes a JSON report under `artifacts/verification/`.

Update the status and task graph at the end of each iteration. Write an ADR for contract or architecture changes and synchronize the architecture and living spec when milestones close. Run `pnpm generate:llms` when the public API or usage guide changes.
