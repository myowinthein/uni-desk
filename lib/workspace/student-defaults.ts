export function studentWorkspaceLifetime({ expiresAt, maxExpiresAt, startedAt, extensionTimes }: {
  expiresAt: Date; maxExpiresAt: Date; startedAt?: Date; extensionTimes?: (Date | string)[] | null;
}) {
  return { expiresAt: expiresAt.toISOString(), maxExpiresAt: maxExpiresAt.toISOString(), serverNow: new Date().toISOString(),
    ...(startedAt && { startedAt: startedAt.toISOString() }),
    ...(extensionTimes && { extensionTimes: extensionTimes.map(time => new Date(time).toISOString()) }),
  };
}
