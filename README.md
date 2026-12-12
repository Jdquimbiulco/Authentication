# Autenticación y Control de Acceso con Keycloak (OIDC + PKCE)

Aplicación web construida con **Node.js 20, Express y EJS** que integra **Keycloak 26** como proveedor de identidad mediante **OpenID Connect (OIDC)** con el flujo **Authorization Code + PKCE (S256)** y **PostgreSQL** como base de datos. Todo el entorno se levanta con un único comando (`docker compose up --build`), importando automáticamente el realm, los clientes, los roles y los usuarios de demostración.

---

## 1. Requisitos previos

- **Docker** (20.10 o superior)
- **Docker Compose** (v2 o superior, comando `docker compose`)
- Puertos disponibles en tu equipo: `3000` (aplicación web) y `8080` (Keycloak)

---

## 2. Cómo levantar el proyecto con Docker

1. **Clona el repositorio y entra a la carpeta:**
   ```bash
   git clone <URL_DE_TU_REPOSITORIO>
   cd Authentication
   ```

2. **Crea el archivo de variables de entorno `.env`:**
   ```bash
   cp .env.example .env
   ```
   Los valores de `.env.example` están listos para que el proyecto funcione de inmediato en local.

3. **Construye y levanta los tres servicios (`postgres`, `keycloak` y `app`):**
   ```bash
   docker compose up --build
   ```
   *(Agrega `-d` si prefieres ejecutarlo en segundo plano y consulta el estado con `docker compose logs -f`.)*

4. **Espera entre 30 y 60 segundos** hasta ver estos mensajes en los logs:
   - `auth-postgres`: `database system is ready to accept connections`
   - `auth-keycloak`: `Realm 'distribuidas' imported` y el servidor escuchando en el puerto `8080`
   - `auth-webapp`: `[OIDC] Descubrimiento completado` y `Aplicación escuchando en http://localhost:3000`

5. **Abre las URLs del proyecto:**
   - **Aplicación web:** `http://localhost:3000`
   - **Consola de administración de Keycloak:** `http://localhost:8080`
   - **Consola de cuenta del usuario:** `http://localhost:8080/realms/distribuidas/account`

6. **Para detener o reiniciar desde cero:**
   ```bash
   # Detener conservando los datos
   docker compose down

   # Borrar el volumen de PostgreSQL y volver a importar el realm
   docker compose down -v
   docker compose up --build
   ```

### Credenciales de demostración (solo desarrollo)

| Cuenta | Usuario | Contraseña | Roles / Uso |
| --- | --- | --- | --- |
| Usuario normal | `usuario` | `Usuario123!` | Rol `user` (acceso a `/dashboard` y `/profile`; recibe `403` en `/admin`) |
| Administrador de la app | `admin` | `Admin123!` | Roles `admin` y `user` (acceso completo, incluido `/admin`) |
| Consola de Keycloak | `admin-kc` | `AdminKC123!` | Administración del realm en `http://localhost:8080` |

> **Nota:** Estas credenciales y los secretos de `.env.example` son únicamente para uso académico y desarrollo local. En Keycloak 26.1.4 `--import-realm` no expande `$(env:NOMBRE)` dentro del JSON sin un *vault*, por lo que `keycloak/realm-export.json` incluye secretos de desarrollo que coinciden con `.env.example`.

---

## 3. Capturas de pantalla

### Página de inicio (`/`)
Pantalla pública principal de la aplicación. Muestra la descripción del sistema, el resumen en cuatro pasos del flujo **Authorization Code + PKCE (S256)** y el acceso directo para iniciar sesión o probar una ruta protegida.

![Página de inicio](Capturas/01-inicio.png)

### Inicio de sesión en Keycloak
Al acceder a `/login` o intentar entrar a una ruta protegida sin sesión, la aplicación redirige al formulario alojado por Keycloak en el realm `distribuidas`, con la opción de autoregistro (`Register`) habilitada.

![Login en Keycloak](Capturas/02-login-keycloak.png)

### Dashboard de usuario (`/dashboard`)
Vista exclusiva para usuarios autenticados. Tras ingresar con `usuario` / `Usuario123!`, presenta la identidad obtenida desde el token, el correo electrónico, los roles asignados (`user`), el estado del refresh token y el acceso rápido para probar `/admin`.

![Dashboard de usuario](Capturas/03-dashboard-usuario.png)

### Acceso denegado en `/admin` (`403`)
Al intentar ingresar a `/admin` con el usuario normal (`usuario`), el servidor verifica `realm_access.roles`, detecta que falta el rol `admin` y responde con una página **403 Acceso denegado** indicando claramente los roles actuales del token.

![Acceso denegado 403](Capturas/04-admin-403.png)

### Panel de administración (`/admin`)
Al iniciar sesión con `admin` / `Admin123!`, se habilita el panel administrativo con las métricas del realm y la lista real de usuarios consultada desde la **Admin REST API de Keycloak** mediante el cliente de servicio `admin-service` (`client_credentials`, solo permiso `view-users`).

![Panel de administración](Capturas/05-panel-admin.png)

### Roles del realm en la consola de Keycloak
Vista de la consola administrativa de Keycloak (`http://localhost:8080`) dentro del realm `distribuidas`, donde están definidos los roles `admin` (compuesto, incluye `user`), `user` y `default-roles-distribuidas` para la asignación automática al registrarse.

![Roles en Keycloak](Capturas/06-keycloak-roles.png)

### Cierre de sesión completo (`/logout`)
Al cerrar sesión, Express destruye la sesión local y ejecuta **RP-initiated logout** en Keycloak enviando `id_token_hint` y `post_logout_redirect_uri`. Keycloak redirige de vuelta a `/?logged_out=true` y exige volver a ingresar la contraseña en el siguiente inicio de sesión.

![Cierre de sesión](Capturas/07-logout.png)

---

## 4. Tecnologías utilizadas

| Componente | Tecnología | Versión |
| --- | --- | --- |
| Backend | Node.js + Express | Node 20 / Express 4.21.2 |
| Motor de vistas | EJS + CSS propio | EJS 3.1.10 |
| Cliente OIDC | `openid-client` | 6.3.3 |
| Sesiones | `express-session` (`httpOnly`, `sameSite=lax`) | 1.18.1 |
| Seguridad HTTP | `helmet` (CSP estricta) | 8.0.0 |
| Proveedor de identidad | Keycloak (`quay.io/keycloak/keycloak`) | 26.1.4 |
| Base de datos | PostgreSQL (`postgres`) | 16.8-alpine |
| Contenedores | Docker y Docker Compose | Multi-etapa (`node:20-alpine`) |

### ¿Por qué Keycloak?

- **Código abierto y autoalojado:** control total sobre usuarios, roles y configuración sin depender de servicios externos.
- **Estándares abiertos:** soporte nativo para **OpenID Connect**, **OAuth 2.0**, **PKCE (S256)**, **RP-initiated logout** y **Client Credentials**.
- **Gestión de identidad completa:** roles de realm y compuestos, autoregistro, recuperación de contraseña y consola web lista para usar.

---

## 5. Arquitectura y flujo de autenticación

### Componentes

```mermaid
flowchart LR
    B["Navegador del usuario"]
    A["App Web (Express + EJS)<br/>http://localhost:3000"]
    K["Keycloak 26<br/>Público: http://localhost:8080<br/>Interno: http://keycloak:8080"]
    P[("PostgreSQL 16<br/>Volumen persistente")]

    B -- "1. GET /login, /dashboard, /admin" --> A
    B -- "2. Login, registro y logout" --> K
    A -- "3. Discovery, token, refresh y Admin API" --> K
    K -- "4. Persistencia de realm, usuarios y roles" --> P
```

### Flujo de login (Authorization Code + PKCE S256)

```mermaid
sequenceDiagram
    actor U as Usuario (Navegador)
    participant App as App Express (webapp)
    participant KC as Keycloak (realm distribuidas)

    U->>App: GET /login (o ruta protegida)
    App->>App: Genera state, nonce y PKCE (code_verifier / code_challenge S256)
    App-->>U: Redirect 302 a http://localhost:8080/.../auth
    U->>KC: Ingresa credenciales (o se registra)
    KC-->>U: Redirect 302 a /callback?code=...&state=...
    U->>App: GET /callback?code=...&state=...
    App->>App: Valida state
    App->>KC: POST http://keycloak:8080/.../token (code + code_verifier + client_secret)
    KC-->>App: access_token, id_token, refresh_token
    App->>App: Valida firma, issuer, audience, nonce y realm_access.roles
    App-->>U: Cookie de sesión (httpOnly, sameSite=lax) y redirect a /dashboard
```

### URLs internas y externas en Docker (Keycloak 26)

El navegador accede por `http://localhost:8080`, mientras que el contenedor `app` se comunica con Keycloak por `http://keycloak:8080`. Para mantener el `issuer` consistente sin desactivar validaciones de seguridad:

- `KC_HOSTNAME=http://localhost:8080` fija el *issuer* y las URLs públicas del navegador.
- `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true` permite resolver dinámicamente los endpoints internos (*token*, *JWKS*, Admin API) a través de `http://keycloak:8080`.

La aplicación verifica estrictamente que `metadata.issuer === http://localhost:8080/realms/distribuidas`.

---

## 6. Funcionalidades y rutas

| Ruta | Método | Acceso requerido | Descripción |
| --- | --- | --- | --- |
| `/` | GET | Pública | Portada con descripción, secuencia PKCE y acceso al login. |
| `/login` | GET | Pública | Genera `state`, `nonce` y PKCE, y redirige a Keycloak. |
| `/callback` | GET | Pública | Valida la respuesta OIDC e inicia la sesión en el servidor. |
| `/logout` | GET | Pública / Autenticado | Destruye la sesión local y cierra la sesión SSO en Keycloak. |
| `/dashboard` | GET | Autenticado (`user` o `admin`) | Muestra identidad, correo, roles y estado del token. |
| `/profile` | GET | Autenticado (`user` o `admin`) | Muestra los claims decodificados del token y enlace a la consola de cuenta. |
| `/admin` | GET | Rol `admin` | Panel con métricas y lista de usuarios consultada vía Admin REST API. |
| `/health` | GET | Pública | Endpoint JSON de estado de la aplicación. |

---

## 7. Roles y gestión de usuarios en Keycloak

- **`user`:** rol estándar incluido en `default-roles-distribuidas`, por lo que todo usuario nuevo lo recibe automáticamente.
- **`admin`:** rol compuesto que incluye `user`, otorgando acceso tanto a `/dashboard` y `/profile` como a `/admin`.
- **`admin-service`:** cliente de servicio (`client_credentials`) con permiso mínimo `view-users` de `realm-management`.

Para crear usuarios o roles manualmente:

1. Entra a `http://localhost:8080` con `admin-kc` / `AdminKC123!`.
2. Selecciona el realm **`distribuidas`** en el menú superior izquierdo.
3. En **Users → Add user** crea un usuario, asigna su contraseña en **Credentials** y su rol en **Role mapping**.
4. En **Realm roles → Create role** puedes crear nuevos roles y añadirlos a `default-roles-distribuidas` si deseas que se asignen automáticamente.

---

## 8. Estructura del proyecto

```text
.
├── app/
│   ├── src/
│   │   ├── config/oidc.js             # Descubrimiento OIDC con reintentos y helpers JWT
│   │   ├── middleware/auth.js         # requireAuth (refresh automático) y requireRole
│   │   ├── public/css/styles.css      # Sistema visual propio y responsivo
│   │   ├── routes/
│   │   │   ├── admin.js               # Ruta /admin (solo rol admin)
│   │   │   ├── auth.js                # Rutas /login, /callback y /logout
│   │   │   └── pages.js               # Rutas /, /dashboard y /profile
│   │   ├── services/keycloak-admin.js # Cliente Admin REST API (client_credentials)
│   │   ├── views/                     # Plantillas EJS (index, dashboard, profile, admin, 403, 404, error)
│   │   └── server.js                  # Servidor Express, Helmet y sesiones
│   ├── .dockerignore
│   ├── Dockerfile                     # Multi-etapa (node:20-alpine, usuario no root)
│   └── package.json
├── Capturas/                          # Capturas de pantalla usadas en este README
│   ├── 01-inicio.png
│   ├── 02-login-keycloak.png
│   ├── 03-dashboard-usuario.png
│   ├── 04-admin-403.png
│   ├── 05-panel-admin.png
│   ├── 06-keycloak-roles.png
│   └── 07-logout.png
├── keycloak/
│   └── realm-export.json              # Realm distribuidas, roles, clientes y usuarios demo
├── .env.example                       # Plantilla documentada de variables de entorno
├── .gitignore
├── docker-compose.yml                 # postgres + keycloak + app
└── README.md
```

---

## 9. Solución de problemas comunes

- **Keycloak tarda en iniciar:** la primera vez crea el esquema en PostgreSQL e importa el realm (30–60 s). Revisa el progreso con `docker compose logs -f keycloak`.
- **Error de `issuer` o `redirect_uri` inválida:** abre la app en `http://localhost:3000` (no `127.0.0.1`) y confirma que `APP_BASE_URL` y `KEYCLOAK_PUBLIC_URL` coincidan en tu `.env`.
- **Puerto `3000` u `8080` ocupado:** detén el servicio que use ese puerto (por ejemplo con `docker ps` y `docker stop <contenedor>`).
- **No se aplican cambios en `realm-export.json`:** Keycloak solo importa el realm cuando la base de datos está vacía. Reinicia el volumen con `docker compose down -v && docker compose up --build`.

---

## 10. Autor

- **Nombre:** Juan Diego Quimbiulco
- **Carrera:** Ingeniería de Software
- **Universidad:** Universidad de las Fuerzas Armadas ESPE
- **Asignatura:** Aplicaciones Distribuidas
- **NRC:** 36880
