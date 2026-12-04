# Keep a merged-cell editor inside its visible pane

Opening an editor on a partially visible merge could scroll the viewport to its input. That changed the virtual mount while the user was typing, sometimes replacing the focused input before it could commit.

Focus the default text editor without native scrolling. Place merged-cell editors inside the intersection of the merge, visible body, and column pane. Limit the editor to one row of height. The spreadsheet retains the logical anchor for editing and keyboard navigation.
