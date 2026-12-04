# Replay only grid query history changes

A same-document Back or Forward action can change a different grid's URL parameters or a host's route state. Dispatching every `popstate` as a query edit cancels debounced search and can replace a partially acknowledged controlled intent.

Keep a normalized key for the grid's last observed location. Refresh it after each history write and compare it with the decoded query when history is traversed. Only a change to that key enters the replay path. The browser adapter still reports history events to its listeners, and actual query replay keeps the existing controlled confirmation and request generation rules.

The packed browser cases exercise two independent grids, a controlled acknowledgement interrupted by a host's drawer navigation, and late requests that resolve after Back and Forward.
