export async function passkeyRequest<T>(body: unknown) {
  const response = await fetch('/api/admin/passkeys', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Could not use a passkey.');
  return result as T;
}
