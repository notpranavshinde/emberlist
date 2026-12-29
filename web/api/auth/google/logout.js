import {
  assertSameOrigin,
  clearAuthCookies,
  handleApiError,
  json,
  methodNotAllowed,
  setNoStore,
} from '../../_lib/auth.js';
import { enforceRateLimit } from '../../_lib/rate-limit.js';

export default async function handler(req, res) {
  setNoStore(res);
  if (req.method !== 'POST') {
    methodNotAllowed(res, ['POST']);
    return;
  }

  try {
    assertSameOrigin(req);
    await enforceRateLimit(req, res, {
      name: 'oauth-logout',
      limit: 20,
      windowSeconds: 10 * 60,
      includeSession: true,
    });
    clearAuthCookies(res);
    json(res, 200, { ok: true });
  } catch (error) {
    handleApiError(res, error);
  }
}
