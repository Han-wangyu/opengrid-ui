// Leaf module: the row alias must stay dependency-free so feature packages
// (find, editors, menus) never import back through the top-level types module,
// which itself references feature-level option and event contracts.
export type CompatRow = Record<string, unknown>;
