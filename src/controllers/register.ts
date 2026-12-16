import { type Request, type Response, Router } from 'express'
import { safeRedirect } from '../utils/safeRedirect'
import { isValidEmail } from '../utils/email'
import type { AuthService } from '../services/authService'
import type { RegisterService } from '../services/registerService'
import { signIn } from '../middleware/authentication'
import { saveBrowserState, tokenHash } from '../middleware/browserState'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'

const rateLimitDisabled = () => process.env.RATE_LIMIT_DISABLED === 'true'

const createRegisterLimiter = () =>
  rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
    skip: rateLimitDisabled,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).render('register', {
        error: 'Too many registration attempts. Please try again later.',
        email: String(req.body?.email ?? '').trim(),
        returnTo: safeRedirect(req.body?.returnTo),
      })
    },
  })

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const GENERIC_ERROR = 'Email or password is incorrect. Please try again.';
const UNAVAILABLE_ERROR =
  'We could not register your account right now. Please try again later.'

export function createAccountRouter(
  authService: AuthService,
  registerService: RegisterService,
): Router {
  const router = Router()
  const registerLimiter = createRegisterLimiter()

  router.get('/register', (req: Request, res: Response) => {
    if (req.auth) {
      res.redirect('/account')
      return
    }
    res.render('register', {
      returnTo: safeRedirect(req.query.returnTo),
      registered: req.query.registered === '1',
    })
  })

  router.post(
    '/register',
    registerLimiter,
    async (req: Request, res: Response) => {
      const body = req.body ?? {}
      const email = String(body.email ?? '').trim()
      const password = String(body.password ?? '')
      const confirmPassword = String(body.confirmPassword ?? '')
      const returnTo = safeRedirect(body.returnTo)

      const renderError = (
        status: number,
        error: string,
        showRegisterLink = false,
      ) =>
        res
          .status(status)
          .render('register', { error, email, returnTo, showRegisterLink })

      if (!isValidEmail(email)) {
        renderError(401, GENERIC_ERROR)
        return
      }
      if (password.length < 8 || password.length > 16) {
        renderError(401, GENERIC_ERROR)
        return
      }
      if (password !== confirmPassword) {
        renderError(401, GENERIC_ERROR)
        return
      }
      const result = await authService.uniqueEmail(email)
      if (result.status === 'not_unique') return renderError(409, GENERIC_ERROR)
      if (result.status === 'error') return renderError(503, UNAVAILABLE_ERROR)

      const registerResult = await registerService.register(email, password)
      if (registerResult.status === 'existing')
        return renderError(409, GENERIC_ERROR)
      if (registerResult.status === 'error')
        return renderError(503, UNAVAILABLE_ERROR)

      req.browserState.pendingRegistrationEmail = email.toLowerCase()
      saveBrowserState(req, res)
      const loginResult = await authService.login(
        email,
        password,
        req.ip ?? 'unknown',
      )

      if (loginResult.status !== 'success') {
        const status =
          loginResult.status === 'locked'
            ? 429
            : loginResult.status === 'error'
              ? 503
              : 401
        const error =
          loginResult.status === 'locked'
            ? 'Registration was processed, but sign-in is temporarily locked. Please try signing in later.'
            : 'Registration was processed, but automatic sign-in failed. Please sign in.'
        return res
          .status(status)
          .render('register', { registered: true, error })
      }

      try {
        await signIn(req, res, loginResult.accessToken, loginResult.customerId)
        req.browserState.registrationTokenHash = tokenHash(
          loginResult.accessToken,
        )
        saveBrowserState(req, res)
        res.redirect(303, '/register/details')
      } catch (error) {
        console.error('Registration JWT sign-in failed', error)
        res.status(503).render('register', {
          registered: true,
          error:
            'Registration was processed, but automatic sign-in failed. Please sign in.',
        })
      }
    },
  )

  return router
}
