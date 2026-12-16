import { type Request, type RequestHandler, type Response, Router } from 'express';
import type { TokenClient } from '../clients/tokenClient';
import {
  cookieOptions,
  newBrowserState,
  readCookie,
  saveBrowserState,
} from './browserState';

export const AUTH_COOKIE = 'access_token';

export function clearAuthentication(req: Request, res: Response): void {
  delete req.auth;
  res.clearCookie(AUTH_COOKIE, cookieOptions());
  req.browserState = newBrowserState();
  saveBrowserState(req, res);
}

export async function signIn(
  req: Request,
  res: Response,
  accessToken: string,
  customerId?: string,
  adminOnly = false,
): Promise<void> {
  const identity = await req.tokenClient.getIdentity(accessToken);
  if (!identity || (customerId && identity.customerId !== customerId)
    || (adminOnly && identity.accessLevel !== 1)) {
    throw new Error('Backend returned an invalid access token or identity');
  }
  req.auth = { ...identity, accessToken };
  req.browserState = newBrowserState();
  saveBrowserState(req, res);
  res.cookie(AUTH_COOKIE, accessToken, cookieOptions());
}

export async function signOut(req: Request, res: Response): Promise<void> {
  const token = req.auth?.accessToken;
  clearAuthentication(req, res);
  if (token) await req.tokenClient.logout(token);
}

const validationFailure = Router({ caseSensitive: true, strict: true });

validationFailure.post(['/logout', '/admin/account/logout'], (req, res) => {
  clearAuthentication(req, res);
  res.status(503).render('error', {
    message: 'You have been signed out in this browser, but we could not revoke your token. Please try again later.',
  });
});

validationFailure.use((_req, res) => {
  res.status(503).render('error', {
    message: 'We could not verify your sign-in right now. Please try again later.',
  });
});

export function createAuthentication(client: TokenClient): RequestHandler {
  return async (req, res, next) => {
    req.tokenClient = client;
    res.set('Cache-Control', 'no-store');
    const token = readCookie(req, AUTH_COOKIE);
    if (!token) {
      next();
      return;
    }

    try {
      const identity = await client.getIdentity(token);
      if (identity) req.auth = { ...identity, accessToken: token };
      else clearAuthentication(req, res);
    } catch (error) {
      console.error('Token validation failed', error);
      validationFailure(req, res, next);
      return;
    }
    next();
  };
}
