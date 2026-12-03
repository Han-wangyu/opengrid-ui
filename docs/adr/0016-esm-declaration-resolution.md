# Resolve declarations in ESM consumers

OpenGrid publishes ESM packages. TypeScript could compile the browser fixtures with the legacy Node resolver, while consumers using Node16 resolution lost exports from declaration files that referred to sibling modules without extensions. TypeScript 4.9 also rejected two declarations that inferred the generic typed array signature introduced in TypeScript 5.

Qualify relative references between emitted declaration files with the ESM specifier TypeScript expects. Keep the offset return type compatible with TypeScript 4.9 and use Ant Design's package entry for the column types used by the adapter.

The packed matrix typechecks a dedicated ESM consumer across all public JavaScript entry points. It also checks the semantics of every emitted OpenGrid declaration in each resolution mode and continues to exercise browser applications with the legacy resolver.
