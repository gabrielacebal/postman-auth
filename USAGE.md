# Using the Token to Consume Microfrontend APIs

## Installation

1. In the project root directory, `C:\Projects`, extract the `POSTAMAN-AUTH` project folder.

2. Add the following code to the microfrontend's `Api.tsx` file:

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
// localStorage.setItem('cob_local_token', '<token>')

const isLocal =
  'https://rec-search-code-service-interfaces-ar.apps.cla294.florence.it'

const LOCAL_TOKEN_KEY = 'cob_local_token'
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

## Usage Configuration

1. Open the `.env` file in the `POSTAMAN-AUTH` project and update the `KC_ENV` variable according to the environment you need to use:

```env
KC_ENV=desa
```

or:

```env
KC_ENV=test
```

2. Open a terminal, navigate to the `POSTAMAN-AUTH` project directory, and run the following command:

```bash
node token-server.mjs
```

3. In the microfrontend's `Api.tsx` file, update the `BASE_URL` variable according to the environment being used, either `desa` or `test`.

For example, the development environment configuration should look like this:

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
