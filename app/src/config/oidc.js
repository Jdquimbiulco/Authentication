import * as client from 'openid-client';

const KEYCLOAK_REALM = process.env.KEYCLOAK_REALM || 'distribuidas';
const KEYCLOAK_PUBLIC_URL = (process.env.KEYCLOAK_PUBLIC_URL || 'http://localhost:8080').replace(/\/+$/, '');
const KEYCLOAK_INTERNAL_URL = (process.env.KEYCLOAK_INTERNAL_URL || KEYCLOAK_PUBLIC_URL).replace(/\/+$/, '');
const KEYCLOAK_CLIENT_ID = process.env.KEYCLOAK_CLIENT_ID || 'webapp';
const KEYCLOAK_CLIENT_SECRET = process.env.KEYCLOAK_CLIENT_SECRET || '';
const APP_BASE_URL = (process.env.APP_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');

export const config = {
  realm: KEYCLOAK_REALM,
  publicUrl: KEYCLOAK_PUBLIC_URL,
  internalUrl: KEYCLOAK_INTERNAL_URL,
  issuer: `${KEYCLOAK_PUBLIC_URL}/realms/${KEYCLOAK_REALM}`,
  discoveryUrl: `${KEYCLOAK_INTERNAL_URL}/realms/${KEYCLOAK_REALM}/.well-known/openid-configuration`,
  accountConsoleUrl: `${KEYCLOAK_PUBLIC_URL}/realms/${KEYCLOAK_REALM}/account`,
  adminConsoleUrl: `${KEYCLOAK_PUBLIC_URL}/admin/master/console/#/${KEYCLOAK_REALM}`,
  clientId: KEYCLOAK_CLIENT_ID,
  clientSecret: KEYCLOAK_CLIENT_SECRET,
  appBaseUrl: APP_BASE_URL,
  redirectUri: `${APP_BASE_URL}/callback`,
  postLogoutRedirectUri: `${APP_BASE_URL}/?logged_out=true`,
};

let oidcConfig = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function usesHttp(urlString) {
  return urlString.startsWith('http://');
}

/**
 * Decodifica el payload de un JWT ya validado por openid-client.
 * Nunca se usa para confiar en tokens no verificados.
 */
export function decodeJwtPayload(jwt) {
  if (!jwt || typeof jwt !== 'string') return {};
  const parts = jwt.split('.');
  if (parts.length !== 3) return {};
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    return JSON.parse(json);
  } catch {
    return {};
  }
}

/**
 * Extrae los roles del realm desde el claim realm_access.roles.
 * Se prioriza el access token (donde Keycloak incluye realm_access por defecto).
 */
export function extractRealmRoles(accessTokenClaims, idTokenClaims = {}) {
  const fromAccess = Array.isArray(accessTokenClaims?.realm_access?.roles)
    ? accessTokenClaims.realm_access.roles
    : [];
  const fromId = Array.isArray(idTokenClaims?.realm_access?.roles)
    ? idTokenClaims.realm_access.roles
    : [];
  return [...new Set([...fromAccess, ...fromId])];
}

/**
 * Construye los metadatos del usuario que se almacenan en la sesión del servidor.
 * Los tokens sin procesar nunca se pasan a las vistas EJS.
 */
export function buildUserFromClaims(idClaims, accessClaims) {
  const roles = extractRealmRoles(accessClaims, idClaims);
  const fullName =
    idClaims.name ||
    [idClaims.given_name, idClaims.family_name].filter(Boolean).join(' ') ||
    idClaims.preferred_username ||
    'Usuario';

  return {
    sub: idClaims.sub,
    username: idClaims.preferred_username || accessClaims.preferred_username || 'usuario',
    fullName,
    firstName: idClaims.given_name || '',
    lastName: idClaims.family_name || '',
    email: idClaims.email || 'No especificado',
    emailVerified: Boolean(idClaims.email_verified),
    roles,
    // Filtramos solo los roles de negocio para mostrarlos de forma limpia
    appRoles: roles.filter((r) => r === 'admin' || r === 'user'),
    idTokenClaims: idClaims,
    accessTokenClaims: accessClaims,
  };
}

/**
 * Inicializa la configuración OIDC consultando el endpoint discovery por la red interna
 * de Docker y validando estrictamente que el issuer coincida con KEYCLOAK_PUBLIC_URL.
 * Reintenta con espera exponencial por si Keycloak aún está arrancando.
 */
export async function initOidc({ maxRetries = 12, initialDelayMs = 2000 } = {}) {
  if (oidcConfig) return oidcConfig;

  let delayMs = initialDelayMs;
  let lastError;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetch(config.discoveryUrl, {
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`Discovery HTTP ${response.status} en ${config.discoveryUrl}`);
      }

      const metadata = await response.json();

      // Validación estricta del issuer: nunca desactivar esta comprobación.
      if (metadata.issuer !== config.issuer) {
        throw new Error(
          `Issuer inesperado. Esperado: "${config.issuer}", recibido: "${metadata.issuer}". ` +
            'Revisa KC_HOSTNAME y KEYCLOAK_PUBLIC_URL.'
        );
      }

      const cfg = new client.Configuration(metadata, config.clientId, config.clientSecret);

      // Solo se permiten peticiones HTTP sin TLS en entornos locales de desarrollo.
      if (usesHttp(config.internalUrl) || usesHttp(config.publicUrl)) {
        client.allowInsecureRequests(cfg);
      }

      oidcConfig = cfg;
      console.log(
        `[OIDC] Descubrimiento completado (issuer=${metadata.issuer}, internal=${config.internalUrl})`
      );
      return oidcConfig;
    } catch (error) {
      lastError = error;
      console.warn(
        `[OIDC] Intento ${attempt}/${maxRetries} fallido: ${error.message}. Reintentando en ${delayMs / 1000}s...`
      );
      if (attempt < maxRetries) {
        await sleep(delayMs);
        delayMs = Math.min(delayMs * 1.5, 15000);
      }
    }
  }

  throw new Error(
    `No se pudo conectar con Keycloak después de ${maxRetries} intentos: ${lastError?.message}`
  );
}

/**
 * Devuelve la configuración OIDC activa. Si aún no se inicializó, intenta inicializarla.
 */
export async function getOidcConfig() {
  if (oidcConfig) return oidcConfig;
  return initOidc({ maxRetries: 3, initialDelayMs: 1000 });
}

export { client };
