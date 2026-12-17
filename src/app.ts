import path from 'node:path'
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import express, { type Express, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import nunjucks from 'nunjucks'
import {
  type AccountClient,
  createAccountClient,
} from './clients/accountClient'
import { createAdminClient } from './clients/adminClient'
import { createTokenClient, type TokenClient } from './clients/tokenClient'
import { adminAccountRouter } from './controllers/adminAccount'
import { createAdminLoginRouter } from './controllers/adminLogin'
import { createAuthRouter } from './controllers/auth-controllers'
import { createBasketRouter } from './controllers/basket'
import { createCheckoutRouter } from './controllers/checkout'
import { createDiscountsRouter } from './controllers/discounts'
import { createImagesRouter } from './controllers/images'
import { createProductEditorRouter } from './controllers/productEditor'
import { createProductsRouter } from './controllers/products'
import { createProfileRouter } from './controllers/profile'
import { createAccountRouter } from './controllers/register'
import { createRegistrationDetailsRouter } from './controllers/registrationDetails'
import { verifyEmailRouter } from './controllers/verifyEmail'
import { createAuthentication } from './middleware/authentication'
import { createBrowserState } from './middleware/browserState'
import { csrfProtection } from './middleware/csrf'
import {
  createLoginThrottle,
  type LoginThrottle,
} from './middleware/loginThrottle'
import { requireAdmin, requireAdminRole } from './middleware/requireAdmin'
import { requireAuth } from './middleware/requireAuth'
import type { Discount } from './models/discount'
import type { ProductWithPrice } from './models/product'
import { createHomeRouter } from './routes/home'
import {
  type AdminAuthService,
  createAdminAuthService,
} from './services/adminAuthService'
import { createAuthService } from './services/authService'
import { type BasketService, createBasketService } from './services/basket'
import {
  type CheckoutService,
  createCheckoutService,
} from './services/checkout'
import {
  activateDiscount,
  createDiscount,
  deactivateDiscount,
  getDiscounts,
} from './services/discounts'
import { fetchImage, type ProxiedImage } from './services/images'
import {
  createProductEditorService,
  type ProductEditorService,
} from './services/productEditor'
import {
  getApiBaseUrl,
  getProducts,
  getProductsWithPrices,
  getProductWithPrice,
  type ProductFilters,
} from './services/products'
import {
  createProfileService,
  type ProfileService,
} from './services/profileService'
import { createRegisterService } from './services/registerService'
import type {
  getSecurityQuestions,
  saveRegistrationDetails,
} from './services/registrationDetails'

interface AppOptions {
  tokenClient?: TokenClient
  saveRegistrationDetails?: typeof saveRegistrationDetails
  getSecurityQuestions?: typeof getSecurityQuestions
  accountClient?: AccountClient
  profileService?: ProfileService
  basketService?: BasketService
  checkoutService?: CheckoutService
  throttle?: LoginThrottle
  adminAuthService?: AdminAuthService
  fetchProducts?: (
    filters?: ProductFilters,
    adminToken?: string,
  ) => Promise<ProductWithPrice[]>
  fetchProduct?: (
    productID: string,
    adminToken?: string,
  ) => Promise<ProductWithPrice | null>
  fetchProxiedImage?: (fileName: string) => Promise<ProxiedImage | null>
  fetchDiscounts?: (token?: string) => Promise<Discount[]>
  productEditorService?: ProductEditorService
  saveDiscount?: typeof createDiscount
  activateDiscount?: typeof activateDiscount
  deactivateDiscount?: typeof deactivateDiscount
}

export function createApp(options: AppOptions = {}): Express {
  const app = express()
  const isProd = process.env.NODE_ENV === 'production'

  if (isProd) app.set('trust proxy', 1)

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.RATE_LIMIT_DISABLED === 'true',
  })
  app.use(limiter)

  const apiOrigin = process.env.API_BASE_URL
    ? new URL(process.env.API_BASE_URL).origin
    : null
  app.use((_req, res, next) => {
    res.locals.cspNonce = randomBytes(16).toString('base64')
    next()
  })
  const cspNonce = (_req: IncomingMessage, res: ServerResponse) =>
    `'nonce-${(res as ServerResponse & { locals: { cspNonce: string } }).locals.cspNonce}'`

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", cspNonce],
          styleSrc: ["'self'", cspNonce],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: apiOrigin ? ["'self'", apiOrigin] : ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      strictTransportSecurity: false,
      xFrameOptions: { action: 'deny' },
    }),
  )

  nunjucks.configure(path.resolve('views'), {
    autoescape: true,
    express: app,
    noCache: !isProd,
  })
  app.set('view engine', 'njk')
  app.use(
    '/static',
    express.static(path.resolve('public'), { index: false, redirect: false }),
  )
  app.use(
    '/images',
    express.static(path.resolve('public/images'), {
      index: false,
      redirect: false,
    }),
  )
  app.use(
    '/assets',
    express.static(path.resolve('src/public'), {
      index: false,
      redirect: false,
    }),
  )

  // Before body parsing, browser state and CSRF so rejected requests still count.
  // Health checks and logouts are exempt; logout has its own throttle that still clears local auth.
  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      skip: (req) =>
        process.env.RATE_LIMIT_DISABLED === 'true' ||
        req.path === '/health' ||
        (req.method === 'POST' &&
          (req.path === '/logout' || req.path === '/admin/account/logout')),
    }),
  )

  app.use(
    '/products/:productID/edit',
    express.urlencoded({ extended: false, limit: '128kb' }),
    express.json({ limit: '8mb' }),
  )
  app.use(express.urlencoded({ extended: false, limit: '10kb' }))
  app.use(createBrowserState())
  app.use(csrfProtection)
  app.post(['/logout', '/admin/account/logout'], (_req, res, next) => {
    res.locals.isLogoutRequest = true
    next()
  })
  app.use(
    createAuthentication(
      options.tokenClient ?? createTokenClient(getApiBaseUrl()),
    ),
  )
  app.use((req, res, next) => {
    res.locals.isSignedIn = Boolean(req.auth)
    res.locals.isAdmin = req.auth?.accessLevel === 1
    res.locals.csrfToken = req.browserState.csrfToken
    res.locals.currentPath = req.path
    next()
  })

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', uptime: process.uptime() })
  })

  app.use(
    '/home',
    requireAuth,
    createHomeRouter(options.fetchProducts ?? getProductsWithPrices),
  )

  app.use('/verify-email', verifyEmailRouter)

  app.get('/', (_req: Request, res: Response) => {
    res.redirect('/login')
  })

  const productEditorService =
    options.productEditorService ?? createProductEditorService()
  const fetchProducts = options.fetchProducts
  app.use('/products', createProductEditorRouter(productEditorService))
  app.use(
    '/products',
    createProductsRouter(
      fetchProducts ??
        ((filters, adminToken) =>
          getProductsWithPrices(
            undefined,
            undefined,
            undefined,
            filters,
            adminToken,
          )),
      options.fetchProduct ??
        ((productID, adminToken) =>
          getProductWithPrice(productID, undefined, undefined, adminToken)),
      fetchProducts
        ? (adminToken) =>
            adminToken ? fetchProducts(undefined, adminToken) : fetchProducts()
        : (adminToken) =>
            getProducts(undefined, undefined, undefined, adminToken),
    ),
  )
  app.use(
    '/discounts',
    requireAdminRole,
    createDiscountsRouter(
      options.fetchDiscounts ?? getDiscounts,
      options.saveDiscount ?? createDiscount,
      options.activateDiscount ?? activateDiscount,
      options.deactivateDiscount ?? deactivateDiscount,
    ),
  )
  app.use(
    '/images',
    createImagesRouter(
      options.fetchProxiedImage ??
        ((fileName) => fetchImage(fileName, getApiBaseUrl())),
    ),
  )

  const accountClient =
    options.accountClient ?? createAccountClient(getApiBaseUrl())
  const authService = createAuthService(
    accountClient,
    options.throttle ?? createLoginThrottle(),
  )

  app.use(createAuthRouter(authService))

  app.get('/forgot-password', (_req, res) => res.render('forgot-password'))
  app.use(
    '/account',
    requireAuth,
    createProfileRouter(
      options.profileService ?? createProfileService(),
      authService,
    ),
  )
  app.use(
    '/basket',
    requireAuth,
    createBasketRouter(options.basketService ?? createBasketService()),
  )
  app.use(
    '/checkout',
    requireAuth,
    createCheckoutRouter(
      options.basketService ?? createBasketService(),
      options.profileService ?? createProfileService(),
      options.checkoutService ?? createCheckoutService(),
    ),
  )
  app.use(
    '/admin/login',
    createAdminLoginRouter(
      options.adminAuthService ??
        createAdminAuthService(createAdminClient(getApiBaseUrl())),
    ),
  )
  app.use('/admin/account', requireAdmin, adminAccountRouter)
  const registerService = createRegisterService(accountClient)
  app.use(createAccountRouter(authService, registerService))
  app.use(
    '/register/details',
    createRegistrationDetailsRouter(
      options.saveRegistrationDetails,
      options.getSecurityQuestions,
    ),
  )

  // Without this, Express's default 404 overwrites the CSP and drops frame-ancestors.
  app.use((_req: Request, res: Response) => {
    res.status(404).render('error', { message: 'Page not found' })
  })

  return app
}
