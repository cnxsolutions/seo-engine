/** What a button of a site's screens asks the server: its answer, or an error that says why in words. */
export async function ask<T>(url: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  }).catch(() => {
    throw new Error('Impossible de joindre le serveur.')
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) throw new Error(data?.error ?? `Le serveur n’a pas répondu comme prévu (erreur ${response.status}).`)
  return data as T
}

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : 'Erreur inconnue.')
