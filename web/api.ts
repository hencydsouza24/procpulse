/** A change on the server. Resolves to the reply, or throws with the server's message. */
export async function send<T = any>(method: 'POST' | 'DELETE', path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {method, headers: {'content-type': 'application/json'}, body: JSON.stringify(body)});
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(reply.msg ?? 'The request failed');
  return reply;
}
