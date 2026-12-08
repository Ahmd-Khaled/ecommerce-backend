import type { RequestHandler } from 'express';
import { BadRequestException, ForbiddenException } from '../Utils/response/error.response';

// Transport checks belong before parsers/routes; JWT verification stays in authentication.
export const requestSecurity: RequestHandler = (req, _res, next) => {
  const reject = (): never => { throw new BadRequestException('Invalid request headers'); };
  // Check the raw URL before Express's query parser can truncate excess parameters.
  const query = req.originalUrl?.split('?')[1];
  if (query && new URLSearchParams(query).size > 1000)
    throw new BadRequestException('Too many query parameters');
  const single = new Set(['authorization', 'host', 'origin', 'content-type']);
  const seen = new Set<string>();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i]!.toLowerCase();
    if (single.has(name) && seen.has(name)) reject();
    seen.add(name);
  }
  const authorization = req.headers.authorization;
  if (authorization !== undefined && !/^(?:user|admin) [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(authorization)) reject();
  const host = req.headers.host;
  if (host !== undefined) {
    if (!/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])(?::\d{1,5})?$/i.test(host)) reject();
    try { new URL(`http://${host}`); } catch { reject(); }
    const allowed = (process.env.ALLOWED_HOSTS ?? '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
    if (allowed.length && !allowed.includes(host.toLowerCase())) reject();
  }
  for (const name of ['origin', 'referer'] as const) {
    const value = req.headers[name];
    if (value === undefined || (name === 'origin' && value === 'null')) continue;
    try {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
        || (name === 'origin' && url.origin !== value)) reject();
    } catch { reject(); }
  }
  const contentType = req.headers['content-type'];
  if (contentType !== undefined && !/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?:\s*;[^\r\n]*)?$/.test(contentType)) reject();
  const cookieNames = new Set<string>();
  for (const pair of (req.headers.cookie ?? '').split(';')) {
    const name = pair.split('=')[0]?.trim();
    if (name !== 'refreshToken' && name !== 'adminRefreshToken') continue;
    if (cookieNames.has(name)) reject();
    cookieNames.add(name);
  }

  // Refresh cookies are the only ambient credentials. CORS alone is not CSRF protection.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)
    && (req.cookies?.refreshToken !== undefined || req.cookies?.adminRefreshToken !== undefined)) {
    const origins = (process.env.CORS_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
    if ((req.headers['sec-fetch-site'] === 'cross-site' && req.headers.origin === undefined)
      || (req.headers.origin !== undefined && !origins.includes(req.headers.origin))) {
      throw new ForbiddenException('Untrusted cookie request origin');
    }
    // Non-browser clients may omit Origin; SameSite=Lax remains required on refresh cookies.
  }
  next();
};
