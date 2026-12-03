# Core header reordering

## Context

TanStack supplies grouped headers, sizing, and pinning. Core derives column boxes from its leaf order and mounts a virtual window. Core needs a way to move headers that preserves those shared coordinates for body cells, pinned rows, and spreadsheet actions.

## Decision

Add opt-in `Grid.columnReordering`. Each move emits a complete preorder of the current definitions' IDs. Preferences apply within sibling arrays before TanStack builds its header groups. A leaf or whole group can move within one pane and parent. Split groups anchor the panes they occupy. Widths and sorting stay keyed by column ID, and spreadsheet ranges use visual coordinates.

A dedicated grip supports mouse and touch drag, keyboard arrows, and successive activation of two grips. The header owns pointer capture once the gesture starts moving, so the source grip may leave the virtual window. Logical hit testing uses the same pin geometry as the viewport. A frame loop scrolls the center pane near its edges. The order is proposed on drop and the announcement follows acceptance of the move.

## Verification

The packed React 17 fixture covers grouped moves, fixed panes, resizing, sorting, controlled acceptance, keyboard focus, tap, touch drag, and cancellation. The production sandbox scenario drags a column until its source grip has unmounted, drops it over the new virtual window, and reads the correct Worker values at both ends of a 500,000-row dataset.
