# Apply column schema to clipboard values

Pasting over a blank numeric ProGrid cell generated a string patch, and a pasted label could bypass the scalar values configured for a select editor. Registered value types could customize inline editing while their clipboard input still used the previous cell's scalar type.

Let Core delegate clipboard conversion to a host callback during patch preparation. ProGrid uses the parser registered for the target column, then submits the converted values through the existing validation, transaction and undo queue. Generic spreadsheet hosts and columns without a schema parser use the current scalar value for conversion.

Built-in parsers retain numeric and option values, ISO dates, open date ranges and UTC timestamps. An ambiguous option input can retain an existing matching value. Host-specific parsers receive target row context and can replace the schema conversion.
