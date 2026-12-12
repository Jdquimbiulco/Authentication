import { Router } from 'express';
import {
  client,
  config,
  getOidcConfig,
  decodeJwtPayload,
  buildUserFromClaims,
} from '../config/oidc.js';

const router = Router();

/**
 * Inicia el flujo Authorization Code + PKCE (S256) redirigiendo a Keycloak.
 * Genera y almacena en sesión: state, nonce y code_verifier.
 */
router.get('/login', async (req, res, next) => {
  try {
    const oidcConfig = await getOidcConfig();

    const codeVerifier = client.randomPKCECodeVerifier();
    const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
    const state = client.randomState();
    const nonce = client.randomNonce();

    req.session.oidc = {
      codeVerifier,
      state,
      nonce,
    };

    const parameters = {
      redirect_uri: config.redirectUri,
      scope: 'openid profile email',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    };

    const authorizationUrl = client.buildAuthorizationUrl(oidcConfig, parameters);

    // Aseguramos que la sesión quede guardada antes de redirigir
    req.session.save((err) => {
      if (err) return next(err);
      return res.redirect(authorizationUrl.href);
    });
  } catch (error) {
    console.error('[AUTH] Error al iniciar sesión con Keycloak:', error.message);
    return res.status(503).render('error', {
      title: 'Servicio de autenticación no disponible',
      statusCode: 503,
      message: 'No fue posible conectar con Keycloak para iniciar sesión.',
      details:
        'Asegúrate de que el contenedor de Keycloak esté iniciado y saludable, e inténtalo nuevamente en unos segundos.',
    });
  }
});

/**
 * Callback OIDC: valida state, nonce y PKCE code_verifier, e intercambia el
 * authorization code por tokens en el backchannel de Docker.
 */
router.get('/callback', async (req, res) => {
  const oidcSession = req.session?.oidc;

  if (!oidcSession?.state || !oidcSession?.codeVerifier || !oidcSession?.nonce) {
    return res.status(400).render('error', {
      title: 'Sesión de autenticación inválida',
      statusCode: 400,
      message: 'No se encontró el estado de seguridad (state/nonce/PKCE) para completar el inicio de sesión.',
      details: 'Esto puede ocurrir si la sesión expiró o si recargaste el enlace de callback. Vuelve a iniciar sesión.',
    });
  }

  try {
    const oidcConfig = await getOidcConfig();

    // Reconstruimos la URL exacta del callback usando APP_BASE_URL para evitar discrepancias de proxy/host
    const currentUrl = new URL(req.originalUrl, config.appBaseUrl);

    const tokens = await client.authorizationCodeGrant(oidcConfig, currentUrl, {
      pkceCodeVerifier: oidcSession.codeVerifier,
      expectedState: oidcSession.state,
      expectedNonce: oidcSession.nonce,
      idTokenExpected: true,
    });

    const idClaims = tokens.claims();
    const accessClaims = decodeJwtPayload(tokens.access_token);

    req.session.auth = {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token || null,
      idToken: tokens.id_token,
      expiresAt: Math.floor(Date.now() / 1000) + (tokens.expires_in || 300),
      refreshedAt: null,
      refreshCount: 0,
      user: buildUserFromClaims(idClaims, accessClaims),
    };

    const returnTo =
      req.session.returnTo && req.session.returnTo.startsWith('/')
        ? req.session.returnTo
        : '/dashboard';

    delete req.session.oidc;
    delete req.session.returnTo;

    return req.session.save((err) => {
      if (err) {
        return res.status(500).render('error', {
          title: 'Error de sesión',
          statusCode: 500,
          message: 'No se pudo guardar tu sesión local después de autenticar.',
          details: 'Intenta iniciar sesión nuevamente.',
        });
      }
      return res.redirect(returnTo);
    });
  } catch (error) {
    delete req.session.oidc;
    console.error('[AUTH] Error en callback OIDC:', error.message);
    return res.status(401).render('error', {
      title: 'Error al validar la autenticación',
      statusCode: 401,
      message: 'No se pudo completar el inicio de sesión con Keycloak.',
      details:
        'La respuesta de autenticación no superó la validación de seguridad o el código ya fue utilizado. Por favor, inicia sesión de nuevo.',
    });
  }
});

/**
 * Cierre de sesión completo:
 * 1. Construye la URL de RP-initiated logout de Keycloak con id_token_hint y post_logout_redirect_uri.
 * 2. Destruye la sesión local en Express y borra la cookie.
 * 3. Redirige a Keycloak para cerrar también la sesión SSO.
 */
router.get('/logout', async (req, res) => {
  const idToken = req.session?.auth?.idToken;
  let logoutUrl = config.postLogoutRedirectUri;

  try {
    const oidcConfig = await getOidcConfig();
    const params = {
      post_logout_redirect_uri: config.postLogoutRedirectUri,
    };

    if (idToken) {
      params.id_token_hint = idToken;
    }

    logoutUrl = client.buildEndSessionUrl(oidcConfig, params).href;
  } catch (error) {
    console.warn('[AUTH] No se pudo construir end_session_url de Keycloak:', error.message);
  }

  req.session.destroy((err) => {
    if (err) {
      console.warn('[AUTH] Error destruyendo la sesión local:', err.message);
    }
    res.clearCookie('espe.sid');
    return res.redirect(logoutUrl);
  });
});

export default router;
