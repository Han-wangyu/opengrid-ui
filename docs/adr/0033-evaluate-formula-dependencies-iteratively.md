# Evaluate formula dependencies iteratively

Valid reference chains could exhaust the JavaScript call stack when a formula appeared before its inputs in the initial cell batch. The resulting `#REF!` depended on the engine and input order.

Yield unresolved cell reads from the expression evaluator. Resume each formula with the value of its requested cell, computed using an explicit stack of active formulas. This keeps `IF` evaluation lazy and detects circular references when a formula reads an active cell. The reverse dependency graph still determines which results to invalidate when inputs change.

Both the Worker and the in-process sheet use the same evaluator. The synchronous `evaluateFormula` entry point resolves cell reads with the supplied callback.
