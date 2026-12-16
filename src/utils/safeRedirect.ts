export function safeRedirect(target: unknown, fallback = '/home'): string {
  if (typeof target !== 'string') return fallback

  const value = target.trim()
  if (!value) return fallback

  // Only allow absolute local paths (single leading slash), never protocol-relative.
  if (!value.startsWith('/') || value.startsWith('//')) return fallback
  if (value.includes('\\')) return fallback
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Redirect targets must not contain ASCII control characters.
  if (/[\u0000-\u001F\u007F]/.test(value)) return fallback

  try {
    const base = 'http://localhost'
    const parsed = new URL(value, base)
    if (parsed.origin !== base) return fallback

    return `${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return fallback
  }
}
