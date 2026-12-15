import { type Request, type Response, Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { clearAuthentication, signOut } from '../middleware/authentication';

export const adminAccountRouter = Router();

const logoutLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 30,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
    skip: () => process.env.RATE_LIMIT_DISABLED === 'true',
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
        // Throttling skips backend token revocation only; local sign-out must still happen.
        clearAuthentication(req, res);
        res.status(429).render('error', {
            message: 'You have been signed out in this browser. Too many sign-out requests were made, so your session token was not revoked on the server. Please try again later.',
        });
    },
});

adminAccountRouter.get('/', (_req: Request, res: Response) => {
    res.render('admin-account');
});

adminAccountRouter.post('/logout', logoutLimiter, async (req: Request, res: Response) => {
    try {
        await signOut(req, res);
        res.redirect('/admin/login');
    } catch (error) {
        console.error('Admin JWT sign-out failed', error);
        res.status(503).render('error', {
            message: 'You have been signed out in this browser, but we could not revoke your token. Please try again later.',
        });
    }
});
