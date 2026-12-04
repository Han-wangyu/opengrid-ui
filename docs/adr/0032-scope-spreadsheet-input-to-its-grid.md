# Scope spreadsheet input to its grid

A detail row can contain an editable grid while the parent still has a selected cell. React events from the focused detail grid bubble to its parent. A single paste can reach both command queues, and hit testing during a drag can misinterpret detail coordinates as parent rows.

Use the closest DOM grid to establish event ownership. Leave keyboard and clipboard events, double clicks and context menus on interactive descendants to those controls. For pointer-captured selection and fill gestures, resolve drag points only within the originating grid.

The packed React 17 fixture checks the two selections and edit histories independently. It also exercises a native input and dragging across a nested detail grid.
