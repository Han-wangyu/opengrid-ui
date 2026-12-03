# 0006. Schema-driven cell editing

Pro resolves cell values, editor components and column edit permissions from the same leaf schema used for rendering and query fields. A host can supply a value adapter or override the editor. Core owns selection, editor placement by row and column identity, validation, patch submission and command history. Each editor remains mounted only while editing.

Engine patches and clipboard data use scalar values. Date range editors serialize an ISO date interval and the Pro renderer and local filter also accept legacy date arrays. This lets range edits, interval queries and inverse patches share a value without extending the worker protocol.
