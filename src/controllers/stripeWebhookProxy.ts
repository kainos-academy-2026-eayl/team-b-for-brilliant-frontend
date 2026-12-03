import express, { type Request, type Response, Router } from 'express';
import { getApiBaseUrl } from '../services/products';

// Stripe can only reach the public frontend, so its webhooks are passed to the private backend unchanged.
// The backend checks Stripe's signature, which only matches the exact original bytes, so the body is never parsed here.
export function createStripeWebhookProxy(
    baseUrl: string = getApiBaseUrl(),
    fetchFn: typeof fetch = fetch,
): Router {
    const router = Router();

    router.post(
        '/',
        express.raw({ type: 'application/json', limit: '1mb' }),
        async (req: Request, res: Response) => {
            const signature = req.header('stripe-signature');
            if (!signature || !Buffer.isBuffer(req.body)) {
                res.status(400).json({ error: 'Invalid webhook request' });
                return;
            }

            try {
                const response = await fetchFn(new URL('/webhooks/stripe', baseUrl), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': signature },
                    body: new Uint8Array(req.body),
                    signal: AbortSignal.timeout(10000),
                });
                res.status(response.status).type('application/json').send(await response.text());
            } catch (error) {
                console.error('Stripe webhook could not be forwarded', (error as Error).message);
                res.status(502).json({ error: 'Webhook could not be forwarded' });
            }
        },
    );

    return router;
}
