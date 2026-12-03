# Column filter dialogs own their temporary draft

The main query form and a header filter can be open while the user is editing the same query. A header prompt has one field and needs a separate draft so its search action applies that field on its own.

The header dialog uses the shared schema input and mounts in the nearest grid theme scope. The query controller applies the column edit against committed filters, resets paging through the normal dispatch path, and updates that column in the form draft after the change is accepted.

Escape, outside focus, outside pointer events, and scrolling away dismiss the dialog. Search, clear, and Escape restore focus to the filter button.
