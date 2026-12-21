export async function cloudFetch(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, init)
}
