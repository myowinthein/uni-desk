export class WorkspaceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export class WorkspaceSourceSearchError extends Error {
  constructor() {
    super('Source search is temporarily limited. Retry the answer or ask for staff.');
  }
}
