# Queue spreadsheet edit intents before validation

An asynchronous validator can keep an inline edit pending while a later paste submits and undo runs. The released edit then overwrites the result of both actions.

Reserve a place in command history when each gesture arrives. Range commands start their reads against the visible ordering so a preceding commit can reorder the view without changing their targets. Prepare patches when the command reaches the head of the queue. Use acknowledged writes by stable cell ID to account for actions that overlapped the captured read. Release those values when the queue drains.

Use the commit callback captured with each command. Only an acknowledged batch updates history. A rejected read, validation or commit lets the next command proceed.
