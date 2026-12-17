import { once } from 'node:events'
import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('global rate limit', () => {
  it.each([
    ['true', 200],
    ['false', 429],
  ])(
    'with RATE_LIMIT_DISABLED=%s, request 101 returns %i',
    async (disabled, expectedStatus) => {
      vi.stubEnv('RATE_LIMIT_DISABLED', disabled)
      const app = createApp()

      for (let i = 0; i < 100; i++) {
        await request(app).get('/health').expect(200)
      }

      await request(app).get('/health').expect(expectedStatus)
    },
  )
})

describe('security headers', () => {
  it('prevents framing and hides Express on pages, errors and static assets', async () => {
    const app = createApp()
    const responses = await Promise.all([
      request(app).get('/login'),
      request(app).post('/login').type('form').send({}),
      request(app).get('/static/theme.js'),
    ])

    expect(responses.map((response) => response.status)).toEqual([
      200, 403, 200,
    ])
    for (const response of responses) {
      expect(response.headers['x-frame-options']).toBe('DENY')
      expect(response.headers['x-powered-by']).toBeUndefined()
    }
    expect(responses[0]?.headers['content-security-policy']).toContain(
      "frame-ancestors 'none'",
    )
  })

  it.each(['/robots.txt', '/static', '/assets'])(
    'keeps the full policy on %s instead of the Express default response',
    async (path) => {
      const response = await request(createApp()).get(path)

      expect(response.status).toBe(404)
      expect(response.headers.location).toBeUndefined()
      expect(response.headers['x-frame-options']).toBe('DENY')
      expect(response.headers['content-security-policy']).toContain(
        "frame-ancestors 'none'",
      )
    },
  )
})

describe('Content Security Policy', () => {
  it('protects login, error and static responses with a fresh nonce', async () => {
    const app = createApp()
    const login = await request(app).get('/login')
    const nextLogin = await request(app).get('/login')
    const error = await request(app).post('/login').type('form').send({})
    const asset = await request(app).get('/static/theme.js')

    expect(login.status).toBe(200)
    const policy = login.headers['content-security-policy'] as string
    const nonce = /script-src 'self' 'nonce-([^']+)'/.exec(policy)?.[1]
    expect(nonce).toBeTruthy()
    expect(policy).toContain(`style-src 'self' 'nonce-${nonce}'`)
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("frame-ancestors 'none'")
    expect(policy).toContain("form-action 'self'")
    expect(policy).not.toContain("'unsafe-inline'")
    expect(policy).toContain("img-src 'self' data: blob:")
    expect(policy).not.toMatch(/(?:^|[\s;])(?:https?:|\*)(?=[\s;]|$)/)
    expect(nextLogin.headers['content-security-policy']).not.toBe(policy)
    expect(error.status).toBe(403)
    expect(error.headers['content-security-policy']).toContain(
      "default-src 'self'",
    )
    expect(asset.status).toBe(200)
    expect(asset.headers['content-security-policy']).toContain(
      "default-src 'self'",
    )
  })

  it('permits connections to the configured backend origin', async () => {
    vi.stubEnv('API_BASE_URL', 'https://backend.example.test/api')
    const response = await request(createApp()).get('/verify-email')

    expect(response.headers['content-security-policy']).toContain(
      "connect-src 'self' https://backend.example.test",
    )
  })
})

describe('GET /health', () => {
  it('returns the service status and uptime', async () => {
    const server = createApp().listen(0)
    await once(server, 'listening')

    try {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        throw new Error('Expected the server to listen on a TCP port')
      }

      const response = await fetch(`http://127.0.0.1:${address.port}/health`)

      expect(response.status).toBe(200)
      await expect(response.json()).resolves.toEqual({
        status: 'ok',
        uptime: expect.any(Number),
      })
    } finally {
      server.close()
      await once(server, 'close')
    }
  })
})
