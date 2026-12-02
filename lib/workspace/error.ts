export class WorkspaceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
