import { config } from '../config/oidc.js';

const TOKEN_URL = `${config.internalUrl}/realms/${config.realm}/protocol/openid-connect/token`;
const USERS_URL = `${config.internalUrl}/admin/realms/${config.realm}/users`;

let cachedToken = null;
let tokenExpiresAt = 0;

/**
 * Obtiene un access token para el cliente de servicio (client_credentials)
 * con permisos mínimos de solo lectura (view-users en realm-management).
 */
async function getServiceAccessToken() {
  const now = Date.now();
  // Reutiliza el token mientras le queden al menos 30 segundos de vida
  if (cachedToken && now < tokenExpiresAt - 30_000) {
    return cachedToken;
  }

  const clientId = process.env.KEYCLOAK_ADMIN_CLIENT_ID || 'admin-service';
  const clientSecret = process.env.KEYCLOAK_ADMIN_CLIENT_SECRET || '';

  if (!clientSecret) {
    throw new Error('KEYCLOAK_ADMIN_CLIENT_SECRET no está configurado.');
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
  });

  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!response.ok) {
    throw new Error(
      `Error al obtener token de servicio de Keycloak (HTTP ${response.status}). ` +
        'Verifica KEYCLOAK_ADMIN_CLIENT_ID y KEYCLOAK_ADMIN_CLIENT_SECRET.'
    );
  }

  const data = await response.json();
  cachedToken = data.access_token;
  tokenExpiresAt = now + (Number(data.expires_in) || 60) * 1000;
  return cachedToken;
}

/**
 * Lista los usuarios del realm usando la Admin REST API de Keycloak.
 * Nunca devuelve hashes, credenciales ni tokens.
 */
export async function listRealmUsers({ max = 100 } = {}) {
  const accessToken = await getServiceAccessToken();
  const url = `${USERS_URL}?max=${encodeURIComponent(String(max))}`;

  let response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  // Si el token expiró justo en el borde, limpiamos caché y reintentamos una vez
  if (response.status === 401) {
    cachedToken = null;
    tokenExpiresAt = 0;
    const freshToken = await getServiceAccessToken();
    response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${freshToken}`,
        Accept: 'application/json',
      },
    });
  }

  if (!response.ok) {
    throw new Error(`No se pudo consultar la lista de usuarios (HTTP ${response.status}).`);
  }

  const users = await response.json();

  return users.map((u) => ({
    id: u.id,
    username: u.username,
    firstName: u.firstName || '',
    lastName: u.lastName || '',
    fullName: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.username,
    email: u.email || '—',
    enabled: Boolean(u.enabled),
    emailVerified: Boolean(u.emailVerified),
    createdAt: u.createdTimestamp
      ? new Date(u.createdTimestamp).toLocaleString('es-EC', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—',
  }));
}
