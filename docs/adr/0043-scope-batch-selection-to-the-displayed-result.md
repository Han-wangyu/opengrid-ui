# Scope batch selection to the displayed result

A paged request can retain the previous rows while the controls describe a new page, category, sort or filter. Use the query associated with the displayed result to determine whether its row controls are actionable. Retain selected keys across queries so that each bulk action only changes its own scope.

An unpaged source supplies canonical row IDs. Core reports loaded IDs from the unpadded body window, excluding sticky panes and placeholders. Pro feeds that report directly to the header checkbox so that scrolling keeps the column model and other Pro controls stable. The synthetic selection column stays outside the source projection.

Use the native checkbox's mixed state. Browser activation clears that state before the change handler, so restore it until a controlled host applies the proposed keys. [HTML checkbox state](https://html.spec.whatwg.org/multipage/input.html#checkbox-state-(type=checkbox))
