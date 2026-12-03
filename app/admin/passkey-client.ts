export class PasskeyRequestError extends Error {
  constructor(message: string, public readonly field?: 'password') {
    super(message);
  }
}

export async function passkeyRequest<T>(body: unknown) {
  const response = await fetch('/api/admin/passkeys', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new PasskeyRequestError(result.error ?? 'Could not use a passkey.', result.field);
  return result as T;
}
