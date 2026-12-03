import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStripeWebhookProxy } from '../../controllers/stripeWebhookProxy';
import { createTestApp } from '../helpers/createTestApp';

const payload = '{"id":"evt_1",  "note":"café £"}';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Stripe webhook proxy', () => {
    it('forwards the exact body and signature to the backend and returns its status', async () => {
        const fetchFn = vi
            .fn<typeof fetch>()
            .mockResolvedValue(new Response('{"error":"Invalid Stripe signature"}', { status: 400 }));
        const app = express().use('/webhooks/stripe', createStripeWebhookProxy('http://backend.test', fetchFn));

        const response = await request(app)
            .post('/webhooks/stripe')
            .set('Content-Type', 'application/json')
            .set('Stripe-Signature', 't=1,v1=abc')
            .send(payload);

        expect(response.status).toBe(400);
        const [url, init] = fetchFn.mock.calls[0] ?? [];
        expect(String(url)).toBe('http://backend.test/webhooks/stripe');
        expect(new Headers(init?.headers).get('Stripe-Signature')).toBe('t=1,v1=abc');
        expect(Buffer.from(init?.body as Uint8Array).toString('utf8')).toBe(payload);
    });

    it('rejects a request without a Stripe signature without calling the backend', async () => {
        const fetchFn = vi.fn<typeof fetch>();
        const app = express().use('/webhooks/stripe', createStripeWebhookProxy('http://backend.test', fetchFn));

        const response = await request(app)
            .post('/webhooks/stripe')
            .set('Content-Type', 'application/json')
            .send(payload);

        expect(response.status).toBe(400);
        expect(fetchFn).not.toHaveBeenCalled();
    });

    it('is reachable in the full app without a CSRF token', async () => {
        vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 200 })));

        const response = await request(createTestApp())
            .post('/webhooks/stripe')
            .set('Content-Type', 'application/json')
            .set('Stripe-Signature', 't=1,v1=abc')
            .send(payload);

        expect(response.status).toBe(200);
    });
});
