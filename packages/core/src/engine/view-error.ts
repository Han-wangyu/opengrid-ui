const supersededView = 'OPENGRID_SUPERSEDED_VIEW';

export class SupersededViewError extends Error {
  readonly code = supersededView;
}

export function isSupersededView(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === supersededView;
}
