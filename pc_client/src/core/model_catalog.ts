export async function fetchModelCatalog(baseUrl: string, apiKey: string): Promise<string[]> {
  const root = baseUrl.replace(/\/+$/, '')
  const url = root.endsWith('/v1') ? `${root}/models` : `${root}/v1/models`
  const res = await fetch(url, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
  })
  if (!res.ok) return []
  const data = (await res.json()) as { data?: Array<{ id?: string }> }
  return (data.data ?? []).map((item) => item.id ?? '').filter(Boolean)
}
