# POSTAMAN-AUTH Token Server

This project provides a local token server used by COB microfrontends to obtain and automatically refresh a Keycloak access token when running locally.

In development (`desa`) and production environments, authentication is handled through the session cookie injected by the host's Nginx/OpenID Connect configuration. Therefore, the `Authorization` header should only be added when the microfrontend is running locally.

## How It Works

The local token server:

- Retrieves a Keycloak access token.
- Exposes the token through `http://localhost:8099/token`.
- Automatically renews the token when required.
- Allows the microfrontend to cache the token in memory.
- Refreshes the cached token 30 seconds before it expires.
- Supports an optional token override through `localStorage`.

## Prerequisites

Make sure the following tools are installed:

- [Node.js](https://nodejs.org/)
- Access to the required Keycloak environment
- The COB microfrontend repositories
- The `POSTAMAN-AUTH` project files

## Project Location

Extract or copy the `POSTAMAN-AUTH` folder into the main REC workspace:

```text
C:\Projects\POSTAMAN-AUTH
```

Example workspace structure:

```text
C:\Projects
├── POSTAMAN-AUTH
├── rec-common-mf
├── rec-store-mf
├── rec-search-ticket-mf
└── other-microfrontends
```

## Environment Configuration

Open the `.env` file located in the `POSTAMAN-AUTH` project.

Set the `KC_ENV` variable according to the Keycloak environment you need to use.

### Development environment

```env
KC_ENV=desa
```

### Test environment

```env
KC_ENV=test
```

Only one environment should be configured at a time.

## Starting the Token Server

Open a terminal and navigate to the `POSTAMAN-AUTH` directory:

```bash
cd C:/Projects/POSTAMAN-AUTH
```

Start the local token server:

```bash
node token-server.mjs
```

The token endpoint will be available at:

```text
http://localhost:8099/token
```

Keep this terminal running while using the microfrontend locally.

## Microfrontend Configuration

Open the microfrontend's `Api.tsx` file and add the following token management logic.

```tsx
// The backend only requires a Keycloak token in the local environment.
// In development and production environments, authentication is sent through
// a session cookie injected by the host's Nginx/OpenID Connect configuration.
// Therefore, the Authorization header must not be added outside the local environment.
//
// The token is provided by the local token server
// (POSTAMAN-AUTH/token-server.mjs), which automatically renews it.
// The token is cached in memory and refreshed before it expires.
//
// Optional manual override:
// localStorage.setItem('rec_local_token', '<token>')

const isLocal =
  'https://rec-search-code-service-interfaces-ar.apps.cla294.florence.it'

const LOCAL_TOKEN_KEY = 'rec_local_token'
const TOKEN_SERVER_URL = 'http://localhost:8099/token'

let tokenCache: { value: string; exp: number } | null = null

async function getLocalToken(): Promise<string | null> {
  const manual = localStorage.getItem(LOCAL_TOKEN_KEY)

  if (manual) return manual

  if (tokenCache && Date.now() < tokenCache.exp) {
    return tokenCache.value
  }

  try {
    const res = await fetch(TOKEN_SERVER_URL)

    if (!res.ok) {
      return tokenCache?.value ?? null
    }

    const json = (await res.json()) as {
      access_token: string
      expires_in: number
    }

    // Refresh the token 30 seconds before it expires.
    tokenCache = {
      value: json.access_token,
      exp: Date.now() + Math.max(0, json.expires_in - 30) * 1000
    }

    return tokenCache.value
  } catch {
    // If the token server is unavailable, continue using the last known token,
    // or no token if one has not been previously retrieved.
    return tokenCache?.value ?? null
  }
}

if (isLocal) {
  API.addAsyncRequestTransform((request) => async () => {
    const token = await getLocalToken()

    if (token) {
      request.headers = request.headers ?? {}
      request.headers.Authorization = `Bearer ${token}`
    }
  })
}
```

> [!IMPORTANT]
> `isLocal` should represent a Boolean condition that identifies whether the application is running locally. Review the current microfrontend implementation and replace the example value with the appropriate local-environment validation when necessary.

For example:

```tsx
const isLocal =
  window.location.hostname === 'localhost' ||
  window.location.hostname === '127.0.0.1'
```

## API Base URL Configuration

Update the `BASE_URL` variable in the microfrontend's `Api.tsx` file according to the selected environment.

### Development example

```tsx
export const BASE_URL = `${
  window.COB_HOST_MF_GDR
    ? `/api/migrations/rec/${
        auth?.selectedCountry?.toLowerCase() ?? 'ar'
      }`
    : `https://rec-search-code-service-interfaces-${
        auth?.selectedCountry?.toLowerCase() ?? 'ar'
      }-desa.apps.cla294.florence.it`
}`
```

### Test example

Replace the `-desa` environment suffix with the test environment suffix used by the corresponding API:

```tsx
export const BASE_URL = `${
  window.COB_HOST_MF_GDR
    ? `/api/migrations/rec/${
        auth?.selectedCountry?.toLowerCase() ?? 'ar'
      }`
    : `https://rec-search-code-service-interfaces-${
        auth?.selectedCountry?.toLowerCase() ?? 'ar'
      }-test.apps.cla294.florence.it`
}`
```

Verify the exact test URL with the project's environment configuration before using it.

## Optional Manual Token Override

A token can be manually stored in the browser when the local token server should be temporarily bypassed.

Open the browser developer console and run:

```javascript
localStorage.setItem('rec_local_token', '<token>')
```

To remove the manually configured token:

```javascript
localStorage.removeItem('rec_local_token')
```

When a manual token exists, it takes priority over the token returned by the local token server.

## Usage Workflow

1. Open the `POSTAMAN-AUTH/.env` file.
2. Set `KC_ENV` to `desa` or `test`.
3. Start the token server:

   ```bash
   node token-server.mjs
   ```

4. Configure the correct `BASE_URL` in the microfrontend.
5. Start the microfrontend locally.
6. Verify that API requests include the following header:

   ```text
   Authorization: Bearer <access-token>
   ```

## Troubleshooting

### The token endpoint is unavailable

Confirm that the token server is running:

```bash
node token-server.mjs
```

Then verify the endpoint in a browser or API client:

```text
http://localhost:8099/token
```

### API requests return `401 Unauthorized`

Check the following:

- The token server is running.
- The correct `KC_ENV` value is configured.
- The access token has not expired.
- The microfrontend is adding the `Authorization` header.
- The selected API environment matches the Keycloak environment.
- A stale manual token is not stored in `localStorage`.

Remove a stale manual token with:

```javascript
localStorage.removeItem('rec_local_token')
```

### The microfrontend is using the wrong environment

Verify that both configurations point to the same environment:

- `KC_ENV` in `POSTAMAN-AUTH/.env`
- `BASE_URL` in the microfrontend's `Api.tsx`

For example, do not use `KC_ENV=test` with a `-desa` API URL.

### The token server stops working after closing the terminal

The token server runs as a local Node.js process. The terminal must remain open while the microfrontend is being used.

## Security Notes

- Do not commit real access tokens to Git.
- Do not include tokens in screenshots, logs, tickets, or documentation.
- Do not commit sensitive `.env` values.
- Add `.env` to `.gitignore` when it contains credentials or environment-specific secrets.
- Use the manual `localStorage` override only for local troubleshooting.
- Remove manually stored tokens after testing.

Example `.gitignore` entry:

```gitignore
.env
.env.local
```

## License

This project is intended for internal use. Add the appropriate organizational license or usage policy before publishing it outside the company.
