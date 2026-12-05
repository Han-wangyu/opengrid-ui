# Isolate column preferences by profile

A grid can switch between accounts, reports or storage adapters without remounting. Sharing the preference store and its edited fields across those switches could apply one profile's settings to another and write them to the wrong storage target.

Use the key and storage adapter together to scope the initial values, pending restore, edited fields and debounced save. A late read belongs to its original profile. An unsuccessful read leaves the visible controls usable in memory. Successful restores and the saved baseline determine whether a new write is needed.

Flush a scheduled write when a restored profile closes. Queue writes at the key and adapter boundary across grid instances within the page. A subsequent load of that profile waits for its previous write, while an unrelated profile can proceed independently.
