import type { Application } from 'express';

/**
 * Trusts `hops` reverse proxies (TRUST_PROXY), so behind a TLS-terminating load
 * balancer `req.secure` and `req.protocol` follow `X-Forwarded-Proto` and the
 * session cookie gets the Secure flag. 0 leaves Express's default (trust none).
 * Call before mounting routes.
 */
export function applyTrustProxy(app: Application, hops: number): void {
  if (hops > 0) app.set('trust proxy', hops);
}

/** Mounts the server's plain HTTP routes. The `/api` endpoints live in `api-routes.ts`. */
export function registerHttpRoutes(app: Application): void {
  // Liveness only: it never touches the database, so it answers while PostgreSQL is down.
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
}
