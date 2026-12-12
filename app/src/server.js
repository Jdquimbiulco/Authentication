import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';

import { config, initOidc } from './config/oidc.js';
import authRoutes from './routes/auth.js';
import pageRoutes from './routes/pages.js';
import adminRoutes from './routes/admin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || 'dev-only-session-secret-change-me';

const app = express();

// Seguridad HTTP con Helmet (CSP estricta compatible con nuestros estilos locales)
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        scriptSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        formAction: ["'self'", config.publicUrl],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  })
);

// Motor de vistas EJS y archivos estáticos
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));

// Sesiones en memoria (suficiente para esta práctica universitaria)
app.use(
  session({
    name: 'espe.sid',
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      // En desarrollo local con HTTP debe ser false; en producción con HTTPS activar true
      secure: false,
      maxAge: 1000 * 60 * 60 * 4, // 4 horas
    },
  })
);

// Variables globales disponibles en todas las vistas EJS
app.use((req, res, next) => {
  res.locals.currentUser = req.session?.auth?.user || null;
  res.locals.currentPath = req.path;
  res.locals.accountConsoleUrl = config.accountConsoleUrl;
  res.locals.realmName = config.realm;
  next();
});

// Rutas principales
app.use('/', authRoutes);
app.use('/', pageRoutes);
app.use('/', adminRoutes);

// Endpoint interno ligero para monitoreo de la app
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'espe-keycloak-webapp' });
});

// Manejador 404 para rutas inexistentes
app.use((req, res) => {
  res.status(404).render('404', {
    title: 'Página no encontrada (404)',
    requestedPath: req.originalUrl,
  });
});

// Manejador global de errores con mensaje amigable
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[SERVER] Error no controlado:', err);
  res.status(500).render('error', {
    title: 'Error inesperado',
    statusCode: 500,
    message: 'Ocurrió un error interno al procesar tu solicitud.',
    details: 'Revisa los logs del contenedor de la aplicación si el problema persiste.',
  });
});

async function start() {
  try {
    await initOidc();
  } catch (error) {
    // La app igual arranca para poder mostrar páginas amigables y reintentar al recibir /login
    console.error(`[SERVER] Advertencia al iniciar OIDC: ${error.message}`);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SERVER] Aplicación escuchando en ${config.appBaseUrl} (puerto ${PORT})`);
  });
}

start();
