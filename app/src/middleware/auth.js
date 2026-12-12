import {
  client,
  getOidcConfig,
  decodeJwtPayload,
  buildUserFromClaims,
} from '../config/oidc.js';

const EXPIRY_BUFFER_SECONDS = 15;

/**
 * Renueva el access token usando el refresh token almacenado en sesión.
 * Devuelve true si la renovación tuvo éxito, false en caso contrario.
 */
async function tryRefreshSession(req) {
  const auth = req.session?.auth;
  if (!auth?.refreshToken) {
    return false;
  }

  try {
    const oidcConfig = await getOidcConfig();
    const tokens = await client.refreshTokenGrant(oidcConfig, auth.refreshToken);

    const newIdToken = tokens.id_token || auth.idToken;
    const idClaims = tokens.claims ? tokens.claims() : decodeJwtPayload(newIdToken);
    const accessClaims = decodeJwtPayload(tokens.access_token);

    req.session.auth = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || auth.refreshToken,
      idToken: newIdToken,
      expiresAt: Math.floor(Date.now() / 1000) + (tokens.expires_in || 300),
      refreshedAt: new Date().toISOString(),
      refreshCount: (auth.refreshCount || 0) + 1,
      user: buildUserFromClaims(idClaims, accessClaims),
    };

    return true;
  } catch (error) {
    console.warn(`[AUTH] No se pudo renovar el token de sesión: ${error.message}`);
    return false;
  }
}

/**
 * Middleware que exige una sesión autenticada.
 * - Si no hay sesión, redirige al login de Keycloak guardando la URL solicitada.
 * - Si el access token expiró (o está por expirar), intenta renovarlo transparentemente.
 * - Si no se puede renovar, limpia la sesión y redirige al login.
 */
export async function requireAuth(req, res, next) {
  const auth = req.session?.auth;

  if (!auth || !auth.accessToken || !auth.user) {
    req.session.returnTo = req.originalUrl;
    return res.redirect('/login');
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const isExpiredOrExpiring = !auth.expiresAt || nowSeconds >= auth.expiresAt - EXPIRY_BUFFER_SECONDS;

  if (isExpiredOrExpiring) {
    const refreshed = await tryRefreshSession(req);
    if (!refreshed) {
      delete req.session.auth;
      req.session.returnTo = req.originalUrl;
      return res.redirect('/login?reason=session_expired');
    }
  }

  req.user = req.session.auth.user;
  req.authMeta = {
    expiresAt: req.session.auth.expiresAt,
    refreshedAt: req.session.auth.refreshedAt || null,
    refreshCount: req.session.auth.refreshCount || 0,
    hasRefreshToken: Boolean(req.session.auth.refreshToken),
  };

  res.locals.currentUser = req.user;
  return next();
}

/**
 * Middleware de control de acceso por roles (RBAC) verificado siempre en servidor.
 * Los usuarios con rol 'admin' heredan acceso a cualquier ruta que requiera 'user'.
 */
export function requireRole(requiredRole) {
  return (req, res, next) => {
    const roles = req.user?.roles || [];
    const hasAccess = roles.includes(requiredRole) || roles.includes('admin');

    if (!hasAccess) {
      return res.status(403).render('403', {
        title: 'Acceso denegado (403)',
        requiredRole,
        userRoles: req.user?.appRoles?.length ? req.user.appRoles : roles,
      });
    }

    return next();
  };
}
