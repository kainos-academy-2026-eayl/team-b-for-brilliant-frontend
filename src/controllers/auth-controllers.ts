import { type Request, type Response, Router } from 'express'
import type { AuthService } from '../services/authService'
import { safeRedirect } from '../utils/safeRedirect'
import { isValidEmail } from '../utils/email'
import {
  clearAuthentication,
  signIn,
  signOut,
} from '../middleware/authentication'
import { saveBrowserState, tokenHash } from '../middleware/browserState'

import { ipKeyGenerator, rateLimit } from 'express-rate-limit'

const rateLimitDisabled = () => process.env.RATE_LIMIT_DISABLED === 'true'

const createLoginIpLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
    skipSuccessfulRequests: true,
    skip: rateLimitDisabled,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).render('login', {
        error: LOCKED_ERROR,
        email: String(req.body?.email ?? '').trim(),
        returnTo: safeRedirect(req.body?.returnTo),
      })
    },
  })

const createLoginEmailLimiter = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    keyGenerator: (req) =>
      String(req.body?.email ?? '')
        .trim()
        .toLowerCase() || ipKeyGenerator(req.ip ?? ''),
    skipSuccessfulRequests: true,
    skip: rateLimitDisabled,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).render('login', {
        error: LOCKED_ERROR,
        email: String(req.body?.email ?? '').trim(),
        returnTo: safeRedirect(req.body?.returnTo),
      })
    },
  })

const createLogoutLimiter = () =>
  rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 60,
    keyGenerator: (req) => req.auth?.customerId ?? ipKeyGenerator(req.ip ?? ''),
    skip: rateLimitDisabled,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      // Throttling skips backend token revocation only; local sign-out must still happen.
      clearAuthentication(req, res)
      res.status(429).render('error', {
        message:
          'You have been signed out in this browser. Too many sign-out requests were made, so your session token was not revoked on the server. Please try again later.',
      })
    },
  })

const GENERIC_ERROR = 'Email or password is incorrect. Please try again.'
const LOCKED_ERROR = 'Too many failed attempts. Please try again later.'
const UNAVAILABLE_ERROR =
  'We could not sign you in right now. Please try again later.';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export function createAuthRouter(authService: AuthService): Router {
  const router = Router()
  const loginIpLimiter = createLoginIpLimiter()
  const loginEmailLimiter = createLoginEmailLimiter()
  const logoutLimiter = createLogoutLimiter()

  router.get('/login', (req: Request, res: Response) => {
    if (req.auth) {
      res.redirect('/account')
      return
    }
    const notice =
      req.query.notice === 'expired'
        ? 'Your session has expired. Please sign in again.'
        : req.query.returnTo
          ? 'Please sign in to continue.'
          : undefined
    res.render('login', { returnTo: safeRedirect(req.query.returnTo), notice })
  })

  router.post(
    '/login',
    loginIpLimiter,
    loginEmailLimiter,
    async (req: Request, res: Response) => {
      const body = req.body ?? {}
      const email = String(body.email ?? '').trim()
      const password = String(body.password ?? '')
      const returnTo = safeRedirect(body.returnTo)

      const renderError = (
        status: number,
        error: string,
        showRegisterLink = false,
      ) =>
        res
          .status(status)
          .render('login', { error, email, returnTo, showRegisterLink })

      if (!isValidEmail(email) || password.length === 0) {
        renderError(401, GENERIC_ERROR)
        return
      }

      const result = await authService.login(
        email,
        password,
        req.ip ?? 'unknown',
      )

      if (result.status === 'locked') return renderError(429, LOCKED_ERROR)
      if (result.status === 'error') return renderError(503, UNAVAILABLE_ERROR)
      if (result.status === 'not_found') {
        return renderError(401, GENERIC_ERROR)
      }
      if (result.status === 'invalid') return renderError(401, GENERIC_ERROR)

      const resumeRegistration =
        req.browserState.pendingRegistrationEmail === email.toLowerCase()
      try {
        await signIn(req, res, result.accessToken, result.customerId)
        if (resumeRegistration) {
          req.browserState.registrationTokenHash = tokenHash(result.accessToken)
          saveBrowserState(req, res)
        }
        res.redirect(resumeRegistration ? '/register/details' : returnTo)
      } catch (error) {
        console.error('JWT sign-in failed', error)
        return renderError(503, UNAVAILABLE_ERROR)
      }
    },
  )

  router.post('/logout', logoutLimiter, async (req: Request, res: Response) => {
    try {
      await signOut(req, res)
      res.redirect('/login')
    } catch (error) {
      console.error('JWT sign-out failed', error)
      res.status(503).render('error', {
        message:
          'You have been signed out in this browser, but we could not revoke your token. Please try again later.',
      })
    }
  })

  return router
}
