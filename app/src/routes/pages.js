import { Router } from 'express';
import { config } from '../config/oidc.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

/**
 * Formatea una fecha Unix (segundos) para mostrarla de forma legible en el perfil.
 */
function formatEpoch(epochSeconds) {
  if (!epochSeconds) return '—';
  return new Date(epochSeconds * 1000).toLocaleString('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
}

// Página pública de inicio
router.get('/', (req, res) => {
  res.render('index', {
    title: 'Inicio | Autenticación con Keycloak',
    loggedOut: req.query.logged_out === 'true',
  });
});

// Dashboard exclusivo para usuarios autenticados
router.get('/dashboard', requireAuth, (req, res) => {
  res.render('dashboard', {
    title: 'Dashboard | Autenticación con Keycloak',
    user: req.user,
    authMeta: {
      ...req.authMeta,
      expiresAtFormatted: formatEpoch(req.authMeta.expiresAt),
    },
    isAdmin: req.user.roles.includes('admin'),
  });
});

// Perfil exclusivo para usuarios autenticados: muestra los claims ya decodificados (sin exponer JWT crudos)
router.get('/profile', requireAuth, (req, res) => {
  const idClaims = req.user.idTokenClaims || {};
  const accessClaims = req.user.accessTokenClaims || {};

  const safeIdClaims = { ...idClaims };
  const safeAccessClaims = { ...accessClaims };

  res.render('profile', {
    title: 'Perfil y Claims del Token | Autenticación con Keycloak',
    user: req.user,
    accountConsoleUrl: config.accountConsoleUrl,
    tokenTiming: {
      issuedAt: formatEpoch(idClaims.iat),
      expiresAt: formatEpoch(req.authMeta.expiresAt),
      authTime: formatEpoch(idClaims.auth_time),
      refreshCount: req.authMeta.refreshCount,
      hasRefreshToken: req.authMeta.hasRefreshToken,
    },
    idClaimsJson: JSON.stringify(safeIdClaims, null, 2),
    accessClaimsJson: JSON.stringify(safeAccessClaims, null, 2),
  });
});

export default router;
