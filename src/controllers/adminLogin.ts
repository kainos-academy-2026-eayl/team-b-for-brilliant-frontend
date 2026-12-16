import { type Request, type Response, Router } from 'express';
import {
    type AdminAuthService,
    COMPANY_DOMAIN,
} from '../services/adminAuthService';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { safeRedirect } from '../utils/safeRedirect';
import { signIn } from '../middleware/authentication';

const DEFAULT_DESTINATION = '/admin/account';
const ALLOWED_DESTINATIONS: readonly string[] = [DEFAULT_DESTINATION];

// Returns the allowlisted constant, never the user-supplied string, so redirects can't carry user input.
const resolveDestination = (target: unknown): string => {
    const requested = safeRedirect(target, DEFAULT_DESTINATION);
    return ALLOWED_DESTINATIONS.find((destination) => destination === requested)
        ?? DEFAULT_DESTINATION;
};
const INVALID_ERROR = 'Invalid email or password.';
const LOCKED_ERROR = 'Too many attempts. Please try again later.';
const UNAVAILABLE_ERROR = 'Something went wrong. Please try again.';

const rateLimitDisabled = () => process.env.RATE_LIMIT_DISABLED === 'true';

const createLoginLimiter = (
    limit: number,
    keyGenerator: (req: Request) => string,
) => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    keyGenerator,
    skipSuccessfulRequests: true,
    skip: rateLimitDisabled,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
        res.status(429).render('admin-login', {
            email: String(req.body?.email ?? '').trim().toLowerCase(),
            next: resolveDestination(req.body?.next),
            errors: { form: LOCKED_ERROR },
        });
    },
});

export function createAdminLoginRouter(
    adminAuthService: AdminAuthService,
): Router {
    const router = Router();
    const ipLimiter = createLoginLimiter(20, (req) => ipKeyGenerator(req.ip ?? ''));
    const emailLimiter = createLoginLimiter(
        5,
        (req) => String(req.body?.email ?? '').trim().toLowerCase() || ipKeyGenerator(req.ip ?? ''),
    );

    router.get('/', (req: Request, res: Response) => {
        const next = resolveDestination(req.query.next);
        if (req.auth?.accessLevel === 1) {
            res.redirect(next);
            return;
        }
        res.render('admin-login', { next });
    });

    router.post('/', ipLimiter, emailLimiter, async (req: Request, res: Response) => {
        const body = req.body ?? {};
        const email = String(body.email ?? '').trim().toLowerCase();
        const password = String(body.password ?? '');
        const next = resolveDestination(body.next);

        const emailError = !email
            ? 'Enter your email.'
            : !email.endsWith(COMPANY_DOMAIN)
                ? 'Use your company email address.'
                : '';
        const passwordError = password ? '' : 'Enter your password.';

        const renderError = (
            status: number,
            errors: { email?: string; password?: string; form?: string; },
        ) => res.status(status).render('admin-login', { email, next, errors });

        if (emailError || passwordError) {
            renderError(400, { email: emailError, password: passwordError });
            return;
        }

        const result = await adminAuthService.login(email, password);

        if (result.status === 'invalid') return renderError(401, { form: INVALID_ERROR });
        if (result.status === 'locked') return renderError(429, { form: LOCKED_ERROR });
        if (result.status === 'error') return renderError(503, { form: UNAVAILABLE_ERROR });

        try {
            await signIn(req, res, result.accessToken, undefined, true);
            res.redirect(next);
        } catch (error) {
            console.error('Admin JWT sign-in failed', error);
            renderError(503, { form: UNAVAILABLE_ERROR });
        }
    });

    return router;
}
