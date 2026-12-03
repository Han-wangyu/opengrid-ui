# Pro column order follows one preference

ProGrid exposed Core's header reorder option and offered toolbar column settings. The header option did not reach Core. Export snapshots enumerated schema declaration order independently of the displayed headings.

Core handles pointer and keyboard movement over the rendered heading tree. Pro reconciles a proposed order with the full schema, preserving hidden siblings and carrying hidden descendants with moved groups. Header moves write through the same controlled and persistent column preference as toolbar changes. The synthetic selection column anchors the leading pin pane.

CSV and Excel snapshots take their column order from the actual visible Core panes and map the IDs to user schema columns. This keeps export order aligned with pinning and visibility without adding a separate export preference.
