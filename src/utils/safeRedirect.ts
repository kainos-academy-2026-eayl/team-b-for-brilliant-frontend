const BASE_ORIGIN = 'http://localhost'

export function safeRedirect(target: unknown, fallback = '/home'): string {
  if (typeof target !== 'string' || !target.startsWith('/')) return fallback
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Redirect targets must not contain ASCII control characters.
  if (/[\u0000-\u001F\u007F]/.test(target)) return fallback

  // The URL parser drops tabs and newlines, then treats "//" or "/\" as the start of a host. Reject those
  // inputs before parsing, because a host matching BASE_ORIGIN would otherwise pass the origin check.
  if (/^\/[/\\]/.test(target.replace(/[\t\n\r]/g, ''))) return fallback

  let url: URL
  try {
    url = new URL(target, BASE_ORIGIN)
  } catch {
    return fallback
  }

  // Parsing normalises tricks like "/\t/evil.com" or "/\\evil.com" that browsers treat as off-site.
  if (url.origin !== BASE_ORIGIN) return fallback

  const path = `${url.pathname}${url.search}${url.hash}`
  // Dot-segment normalisation (e.g. "/.//evil.com") can still yield a protocol-relative path.
  if (path.startsWith('//') || path.startsWith('/\\')) return fallback

  return path
}
