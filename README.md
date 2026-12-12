# Autenticación y Control de Acceso con Keycloak (OIDC + PKCE)

Aplicación web funcional construida con **Node.js 20, Express y EJS** que integra **Keycloak 26** como proveedor de identidad (IdP) mediante **OpenID Connect (OIDC)** con el flujo **Authorization Code + PKCE (S256)** y **PostgreSQL** como base de datos. Todo el entorno se levanta con un único comando (`docker compose up --build`) con el realm, clientes, roles y usuarios de demostración preconfigurados automáticamente.

---

## 2. Tecnologías utilizadas

| Componente | Tecnología | Versión |
| --- | --- | --- |
| Backend | Node.js + Express | Node 20 / Express 4.21.2 |
| Motor de vistas | EJS (renderizado en servidor) + CSS propio | EJS 3.1.10 |
| Cliente OIDC | `openid-client` | 6.3.3 |
| Sesiones | `express-session` (en memoria, cookie `httpOnly`, `sameSite=lax`) | 1.18.1 |
| Cabeceras de seguridad | `helmet` | 8.0.0 |
| Proveedor de identidad | Keycloak (`quay.io/keycloak/keycloak`) | 26.1.4 |
| Base de datos de Keycloak | PostgreSQL (`postgres`) | 16.8-alpine |
| Contenedores | Docker y Docker Compose | Multi-etapa (`node:20-alpine`) |

### ¿Por qué Keycloak?

- **Código abierto y autoalojado:** permite mantener el control total sobre los datos de identidad y la configuración sin depender de proveedores externos de pago.
- **Estándares abiertos:** implementa nativamente **OpenID Connect (OIDC)** y **OAuth 2.0**, incluyendo Authorization Code + PKCE, RP-initiated logout y Client Credentials.
- **Gestión de roles incluida:** ofrece roles de realm y de cliente, roles compuestos, autoregistro de usuarios, recuperación de contraseña y una consola web administrativa lista para usar.

---

## 3. Arquitectura y flujo de autenticación

### Componentes

```mermaid
flowchart LR
    B["Navegador del usuario"]
    A["App Web (Express + EJS)<br/>http://localhost:3000"]
    K["Keycloak 26<br/>Público: http://localhost:8080<br/>Interno: http://keycloak:8080"]
    P[("PostgreSQL 16<br/>Volumen persistente")]

    B -- "1. GET /login, /dashboard, /admin" --> A
    B -- "2. Login / Logout / Cuenta" --> K
    A -- "3. Backchannel: discovery, token, refresh, Admin API" --> K
    K -- "4. Persistencia de realms, usuarios y roles" --> P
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
    App->>App: Valida firma, issuer, audience y nonce; lee realm_access.roles
    App-->>U: Cookie de sesión (httpOnly, sameSite=lax) y redirect a /dashboard
```

### Decisión sobre URLs en Docker (Keycloak 26 Hostname v2)

El navegador accede a Keycloak mediante `http://localhost:8080`, mientras que el contenedor `app` lo alcanza por la red interna como `http://keycloak:8080`. Para que el `issuer` de los tokens coincida siempre sin desactivar validaciones de seguridad, se configuró Keycloak 26 con:

- `KC_HOSTNAME=http://localhost:8080`: fija el *issuer* y las URLs públicas de navegador (`authorization_endpoint`, `end_session_endpoint`, consola de cuenta).
- `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true`: permite que las llamadas internas desde `app` hacia `http://keycloak:8080` resuelvan dinámicamente los endpoints de *backchannel* (`token_endpoint`, `jwks_uri`, Admin REST API).

La aplicación consulta el *discovery* en `KEYCLOAK_INTERNAL_URL` y **verifica estrictamente** que `metadata.issuer === http://localhost:8080/realms/distribuidas`.

---

## 4. Funcionalidades y tabla de rutas

### Funcionalidades principales

- Inicio de sesión con redirección a Keycloak (Authorization Code + PKCE S256, validación de `state`, `nonce` e `issuer`).
- Cierre de sesión completo: destruye la sesión local de Express y ejecuta *RP-initiated logout* en Keycloak con `id_token_hint` y `post_logout_redirect_uri`.
- Autoregistro de usuarios habilitado en Keycloak con asignación automática del rol `user`.
- Control de acceso por roles (`admin` y `user`) leído desde `realm_access.roles` y validado siempre en el servidor. El rol `admin` es compuesto e incluye acceso a todo lo de `user`.
- Renovación transparente de `access_token` mediante `refresh_token` cuando está por expirar; si falla, se solicita un nuevo inicio de sesión.
- Lectura de usuarios del realm desde la Admin REST API usando el cliente de servicio `admin-service` (`client_credentials`) con permiso mínimo `view-users`.
- Cabeceras HTTP seguras con `helmet` y CSP estricta sin exponer tokens JWT sin procesar en HTML ni en logs.
- Manejo de errores con páginas amigables (`403`, `404`, `503` y error general).

### Tabla de rutas

| Ruta | Método | Acceso requerido | Descripción |
| --- | --- | --- | --- |
| `/` | GET | Pública | Página de inicio con descripción y botón de inicio de sesión. |
| `/login` | GET | Pública | Genera `state`, `nonce` y PKCE, y redirige al login de Keycloak. |
| `/callback` | GET | Pública | Recibe el código de autorización, valida parámetros e inicia la sesión. |
| `/logout` | GET | Pública / Autenticado | Destruye la sesión local y cierra la sesión SSO en Keycloak. |
| `/dashboard` | GET | Autenticado (`user` o `admin`) | Muestra usuario, nombre completo, correo, roles y estado de sesión. |
| `/profile` | GET | Autenticado (`user` o `admin`) | Muestra los claims decodificados del token y enlace a la consola de cuenta de Keycloak. |
| `/admin` | GET | Rol `admin` | Panel administrativo con métricas y lista real de usuarios del realm (Admin REST API). |
| `/health` | GET | Pública | Endpoint JSON de estado básico de la aplicación. |

---

## 5. Requisitos previos

- **Docker** (20.10 o superior)
- **Docker Compose** (v2 o superior, comando `docker compose`)
- Puertos libres en el equipo anfitrión: `3000` (aplicación) y `8080` (Keycloak)

---

## 6. Instrucciones para levantar el proyecto con Docker

1. **Clonar el repositorio:**
   ```bash
   git clone <URL_DE_TU_REPOSITORIO>
   cd Authentication
   ```

2. **Crear el archivo `.env` a partir de la plantilla:**
   ```bash
   cp .env.example .env
   ```
   Los valores de `.env.example` están listos para que el proyecto funcione de inmediato en desarrollo local.

3. **Construir y levantar todos los servicios:**
   ```bash
   docker compose up --build
   ```
   *(Puedes agregar `-d` al final para ejecutar en segundo plano y revisar logs con `docker compose logs -f`.)*

4. **¿Qué esperar en los logs?**
   - `auth-postgres`: muestra `database system is ready to accept connections`.
   - `auth-keycloak`: importa el realm `distribuidas` (`Realm 'distribuidas' imported`) y levanta el servidor HTTP en el puerto `8080` (y el puerto de salud `9000` dentro del contenedor).
   - `auth-webapp`: muestra `[OIDC] Descubrimiento completado` y `[SERVER] Aplicación escuchando en http://localhost:3000`.

5. **URLs disponibles:**
   - **Aplicación web:** `http://localhost:3000`
   - **Consola de administración de Keycloak:** `http://localhost:8080`
   - **Consola de cuenta del usuario (realm `distribuidas`):** `http://localhost:8080/realms/distribuidas/account`

6. **Detener los contenedores (conservando datos):**
   ```bash
   docker compose down
   ```

7. **Reiniciar desde cero (elimina el volumen de PostgreSQL y vuelve a importar el realm):**
   ```bash
   docker compose down -v
   docker compose up --build
   ```

---

## 7. Credenciales de demostración

> **Importante:** Estas credenciales y los secretos de `.env.example` son **únicamente para desarrollo y demostración académica**. No deben usarse en producción.

### Usuarios de la aplicación (realm `distribuidas`)

| Usuario | Contraseña | Roles | Correo |
| --- | --- | --- | --- |
| `admin` | `Admin123!` | `admin`, `user` | `admin@distribuidas.espe.edu.ec` |
| `usuario` | `Usuario123!` | `user` | `usuario@distribuidas.espe.edu.ec` |

### Consola de administración de Keycloak (`http://localhost:8080`)

| Usuario | Contraseña |
| --- | --- |
| `admin-kc` | `AdminKC123!` |

*(Definidas en `.env.example` mediante `KC_BOOTSTRAP_ADMIN_USERNAME` y `KC_BOOTSTRAP_ADMIN_PASSWORD`.)*

> **Nota sobre secretos de cliente en `realm-export.json`:** En Keycloak 26.1.4 la importación mediante `--import-realm` no sustituye `$(env:NOMBRE)` dentro del JSON sin un proveedor de *vault*, por lo que `keycloak/realm-export.json` define secretos de desarrollo (`webapp-dev-secret-change-in-prod` y `admin-service-dev-secret-change-in-prod`) que coinciden con `.env.example`. En un entorno productivo deben rotarse desde la consola de Keycloak y gestionarse mediante un gestor de secretos.

---

## 8. Funcionamiento de roles y administración en Keycloak

- **Roles de realm definidos:**
  - `user`: rol estándar asignado automáticamente a cualquier usuario nuevo porque está incluido dentro del rol compuesto `default-roles-distribuidas`.
  - `admin`: rol compuesto que incluye `user`, otorgando acceso tanto a `/dashboard` y `/profile` como a `/admin`.
- **Verificación en el servidor:** cada petición protegida lee los roles desde `realm_access.roles` del token validado por `openid-client` en la sesión del servidor. El middleware `requireRole('admin')` devuelve HTTP `403` si el usuario no posee el rol.
- **Cliente de servicio (`admin-service`):** utiliza `client_credentials` y únicamente tiene asignado el rol de cliente `view-users` de `realm-management`, aplicando el principio de mínimo privilegio.

### Cómo agregar nuevos usuarios o roles desde la consola de Keycloak

1. Ingresa a `http://localhost:8080` con `admin-kc` / `AdminKC123!`.
2. Selecciona el realm **`distribuidas`** en el menú desplegable superior izquierdo.
3. **Para crear un usuario:** ve a *Users* → *Add user*, completa los datos y guarda. Luego en la pestaña *Credentials* asigna una contraseña (desactiva *Temporary* si deseas que no pida cambiarla) y en *Role mapping* asigna el rol deseado (`admin` o `user`).
4. **Para crear un rol:** ve a *Realm roles* → *Create role*, define el nombre y la descripción. Si quieres que se asigne automáticamente a todos los nuevos usuarios, añádelo a los roles asociados de `default-roles-distribuidas`.

---

## 9. Capturas de pantalla

> Las capturas de la ejecución se encuentran en la carpeta `Capturas/` en la raíz del repositorio.

| Archivo | Descripción de la captura |
| --- | --- |
| `Capturas/01-inicio.png` | Página de inicio pública (`/`) con botón de inicio de sesión. |
| `Capturas/02-login-keycloak.png` | Formulario de inicio de sesión y enlace de registro en Keycloak. |
| `Capturas/03-dashboard-usuario.png` | Dashboard (`/dashboard`) mostrando los datos y roles del usuario autenticado. |
| `Capturas/04-admin-403.png` | Página de acceso denegado (`403`) al intentar entrar a `/admin` con `usuario`. |
| `Capturas/05-panel-admin.png` | Panel `/admin` con el usuario `admin` mostrando la lista de usuarios del realm. |
| `Capturas/06-keycloak-roles.png` | Consola de Keycloak mostrando los roles `admin` y `user` en el realm `distribuidas`. |
| `Capturas/07-logout.png` | Pantalla de confirmación tras cerrar sesión completamente en la app y en Keycloak. |

### Página de inicio
![Página de inicio](Capturas/01-inicio.png)

### Login en Keycloak
![Login en Keycloak](Capturas/02-login-keycloak.png)

### Dashboard de usuario
![Dashboard de usuario](Capturas/03-dashboard-usuario.png)

### Error 403 en `/admin` (usuario sin permisos)
![Acceso denegado 403](Capturas/04-admin-403.png)

### Panel `/admin` (usuario administrador)
![Panel de administración](Capturas/05-panel-admin.png)

### Consola de Keycloak mostrando roles del realm
![Roles en Keycloak](Capturas/06-keycloak-roles.png)

### Cierre de sesión
![Cierre de sesión](Capturas/07-logout.png)

---

## 10. Estructura del proyecto

```text
.
├── app/
│   ├── src/
│   │   ├── config/
│   │   │   └── oidc.js                # Descubrimiento OIDC con reintentos y helpers JWT
│   │   ├── middleware/
│   │   │   └── auth.js                # requireAuth (refresh automático) y requireRole
│   │   ├── public/
│   │   │   └── css/styles.css         # Estilos CSS limpios y responsivos
│   │   ├── routes/
│   │   │   ├── admin.js               # Ruta /admin (solo rol admin)
│   │   │   ├── auth.js                # Rutas /login, /callback y /logout
│   │   │   └── pages.js               # Rutas /, /dashboard y /profile
│   │   ├── services/
│   │   │   └── keycloak-admin.js      # Cliente Admin REST API (client_credentials)
│   │   ├── views/
│   │   │   ├── partials/              # header.ejs y footer.ejs
│   │   │   ├── index.ejs
│   │   │   ├── dashboard.ejs
│   │   │   ├── profile.ejs
│   │   │   ├── admin.ejs
│   │   │   ├── 403.ejs
│   │   │   ├── 404.ejs
│   │   │   └── error.ejs
│   │   └── server.js                  # Servidor Express, Helmet y sesiones
│   ├── .dockerignore
│   ├── Dockerfile                     # Multi-etapa (node:20-alpine, usuario no root)
│   └── package.json
├── Capturas/                          # Capturas de pantalla referenciadas en el README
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

## 11. Solución de problemas comunes

- **Keycloak aún está arrancando:**
  La primera vez, Keycloak crea las tablas en PostgreSQL e importa el realm, lo que puede tardar entre 20 y 60 segundos. Tanto el `healthcheck` de Docker Compose como los reintentos exponenciales en `app/src/config/oidc.js` esperan automáticamente. Puedes verificar el progreso con `docker compose logs -f keycloak`.
- **Error de `issuer` o `redirect_uri` inválida:**
  Asegúrate de acceder a la aplicación usando `http://localhost:3000` (no `127.0.0.1`) y que en tu `.env` coincidan `APP_BASE_URL=http://localhost:3000` y `KEYCLOAK_PUBLIC_URL=http://localhost:8080`.
- **Puerto `3000` u `8080` ocupado:**
  Detén cualquier servicio local que use esos puertos o actualiza el mapeo de puertos en `docker-compose.yml` y las URLs correspondientes en `.env` y `keycloak/realm-export.json`.
- **La importación de `realm-export.json` no se aplica:**
  Keycloak solo importa el realm cuando aún no existe en la base de datos. Si ya habías levantado el proyecto antes, reinicia el volumen de PostgreSQL ejecutando `docker compose down -v && docker compose up --build`.
- **El panel `/admin` no carga la lista de usuarios:**
  Verifica que `KEYCLOAK_ADMIN_CLIENT_SECRET` sea el mismo en `.env` y al momento en que Keycloak importó el realm. Si cambiaste el secreto después del primer arranque, ejecuta `docker compose down -v && docker compose up --build`.

---

## 12. Autor

- **Nombre:** Juan Diego Quimbiulco
- **Carrera:** Ingeniería de Software
- **Universidad:** Universidad de las Fuerzas Armadas ESPE
- **Asignatura:** Aplicaciones Distribuidas
- **NRC:** 36880
