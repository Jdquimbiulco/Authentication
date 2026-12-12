import { Router } from 'express';
import { config } from '../config/oidc.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { listRealmUsers } from '../services/keycloak-admin.js';

const router = Router();

// Panel exclusivo para usuarios con rol 'admin'
router.get('/admin', requireAuth, requireRole('admin'), async (req, res) => {
  let users = [];
  let usersError = null;

  try {
    users = await listRealmUsers();
  } catch (error) {
    console.error('[ADMIN] Error al listar usuarios desde Keycloak Admin API:', error.message);
    usersError = error.message;
  }

  const stats = {
    totalUsers: users.length,
    enabledUsers: users.filter((u) => u.enabled).length,
    verifiedEmails: users.filter((u) => u.emailVerified).length,
    realm: config.realm,
  };

  // Datos de ejemplo para demostrar una vista de administración realista
  const sampleActivity = [
    { event: 'Inicio de sesión OIDC (PKCE S256)', actor: req.user.username, status: 'Correcto' },
    { event: 'Sincronización de usuarios vía Admin API', actor: 'admin-service', status: usersError ? 'Error' : 'Correcto' },
    { event: 'Política de autoregistro', actor: 'Realm distribuidas', status: 'Habilitada (rol user)' },
  ];

  res.render('admin', {
    title: 'Panel de Administración | Autenticación con Keycloak',
    user: req.user,
    users,
    usersError,
    stats,
    sampleActivity,
    adminConsoleUrl: config.adminConsoleUrl,
  });
});

export default router;
