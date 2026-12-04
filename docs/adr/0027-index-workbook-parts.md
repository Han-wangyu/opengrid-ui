# Read worksheets in workbook tab order

The ZIP archive can store worksheet parts in any sequence. Importing the first row of the first tab by walking ZIP entries could instead return a value from a different worksheet.

Use `unzipit` to read the ZIP directory and open parts by name. Resolve worksheet and shared string paths through the package relationships, then open each worksheet when the consumer reaches its tab. Keep the SAX parser and the existing async row iterator. The ZIP reader streams entry contents through the platform's raw deflate decoder, and the parser receives bounded chunks.

An early iterator return closes the active entry without opening the remaining worksheets. Shared strings remain available for indexed lookups throughout the import. The stand-alone Excel writer continues to use `fflate`.
