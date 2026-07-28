// Flujo Authorization Code identity-first (realm claro-ad) en codigo.
// Reutilizado por get-token.mjs (CLI) y token-server.mjs (servidor local).

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))

function loadEnv() {
  try {
    const txt = readFileSync(join(HERE, '.env'), 'utf8')
    for (const line of txt.split(/\r?\n/)) {
      if (line.trim().startsWith('#')) continue
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
      if (m) {
        let v = m[2].trim()
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1)
        }
        if (!(m[1] in process.env)) process.env[m[1]] = v
      }
    }
  } catch {
    // sin .env: se asume entorno
  }
}
loadEnv()

export const CFG = {
  baseUrl: process.env.KC_ENV === 'desa'
    ? process.env.KC_BASE_URL_DESA || 'https://desa-login.florence.it/auth'
    : process.env.KC_BASE_URL_TEST || 'https://test-login.florence.it/auth',
  realm: process.env.KC_REALM || 'claro-ad',
  clientId: process.env.KC_CLIENT_ID || 'host-cobranzas',
  clientSecret: process.env.KC_ENV === 'desa'
    ? process.env.KC_CLIENT_SECRET_DESA || '...' //to complete
    : process.env.KC_CLIENT_SECRET_TEST || '...', //to complete
  redirectUri: process.env.KC_ENV === 'desa'
    ? process.env.KC_REDIRECT_URI_DESA || 'https://desa-nxs-gdr.florence.it/auth'
    : process.env.KC_REDIRECT_URI_TEST || 'https://test-nxs-gdr.florence.it/auth',
  username: process.env.KC_USERNAME || '',
  password: process.env.KC_PASSWORD || ''
}

const tokenEndpoint = () =>
  `${CFG.baseUrl}/realms/${CFG.realm}/protocol/openid-connect/token`

function formLoginAction(html) {
  const m = html.match(/<form[^>]*id="kc-form-login"[^>]*action="([^"]+)"/i)
  return m ? m[1].replace(/&amp;/g, '&') : null
}

// Cookie jar minimo por ejecucion
function makeJar() {
  const jar = new Map()
  return {
    store(res) {
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const [pair] = c.split(';')
        const i = pair.indexOf('=')
        if (i > -1) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
      }
    },
    header: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }
}

// Login completo: devuelve el JSON de token de Keycloak.
export async function fullLogin({ log = () => {} } = {}) {
  if (!CFG.username || !CFG.password) {
    throw new Error('Faltan KC_USERNAME / KC_PASSWORD (completar POSTMAN-AUTH/.env)')
  }
  const jar = makeJar()

  // PASO 1
  const authUrl =
    `${CFG.baseUrl}/realms/${CFG.realm}/protocol/openid-connect/auth` +
    `?client_id=${encodeURIComponent(CFG.clientId)}` +
    `&redirect_uri=${encodeURIComponent(CFG.redirectUri)}` +
    `&response_type=code&scope=openid`

  let res = await fetch(authUrl, { redirect: 'manual', headers: { Cookie: jar.header() } })
  jar.store(res)

  let code = null
  if (res.status === 302) {
    code = new URL(res.headers.get('location'), CFG.baseUrl).searchParams.get('code')
  }

  if (!code) {
    const html1 = await res.text()
    let action = formLoginAction(html1)
    if (!action) throw new Error('[1] No se encontro el form kc-form-login.\n' + html1.slice(0, 600))
    log('[1] pantalla de usuario capturada')

    // PASO 2
    res = await fetch(action, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: jar.header() },
      body: new URLSearchParams({ username: CFG.username })
    })
    jar.store(res)

    if (res.status === 302) {
      code = new URL(res.headers.get('location'), CFG.baseUrl).searchParams.get('code')
    } else {
      const html2 = await res.text()
      action = formLoginAction(html2)
      if (!action) throw new Error('[2] usuario invalido? 200 sin form.\n' + html2.slice(0, 600))
      log('[2] usuario aceptado, pantalla de password capturada')

      // PASO 3
      res = await fetch(action, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: jar.header() },
        body: new URLSearchParams({ password: CFG.password, credentialId: '' })
      })
      jar.store(res)

      if (res.status !== 302) {
        const html3 = await res.text()
        throw new Error('[3] esperaba 302 y llego ' + res.status +
          ' (password incorrecta u OTP/cambio de clave).\n' + html3.slice(0, 600))
      }
      const loc = res.headers.get('location') || ''
      code = new URL(loc, CFG.baseUrl).searchParams.get('code')
      if (!code) throw new Error('[3] 302 sin code en Location: ' + loc)
    }
  }
  log('[3] authorization code obtenido')

  // PASO 4
  const json = await exchangeCode(code, log)
  log('[4] access_token obtenido')
  return json
}

// Token exchange con fallback de metodo de auth del client:
//  1) client_secret en el body (client_secret_post)
//  2) si da invalid_client, reintenta con Authorization: Basic (client_secret_basic)
// El code NO se consume cuando falla la auth del client, asi que se puede reintentar.
async function exchangeCode(code, log = () => {}) {
  const base = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: CFG.redirectUri
  }

  // client publico: sin secret, solo client_id
  if (!CFG.clientSecret) {
    const res = await fetch(tokenEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...base, client_id: CFG.clientId })
    })
    if (res.status === 200) return res.json()
    throw new Error('[4] token exchange fallo (client publico): ' + res.status + '\n' + (await res.text()))
  }

  // intento 1: secret en el body
  let res = await fetch(tokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...base, client_id: CFG.clientId, client_secret: CFG.clientSecret })
  })
  if (res.status === 200) return res.json()

  const body1 = await res.text()
  const invalidClient = res.status === 401 || /invalid_client/.test(body1)
  if (invalidClient && CFG.clientSecret) {
    log('[4] invalid_client por body, reintento con Basic auth...')
    const basic = Buffer.from(`${CFG.clientId}:${CFG.clientSecret}`).toString('base64')
    res = await fetch(tokenEndpoint(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${basic}`
      },
      body: new URLSearchParams(base)
    })
    if (res.status === 200) return res.json()
    throw new Error('[4] token exchange fallo (body y basic): ' + res.status + '\n' + (await res.text()))
  }
  throw new Error('[4] token exchange fallo: ' + res.status + '\n' + body1)
}

// Refresh grant: mas rapido que re-login mientras dure el refresh_token.
export async function refresh(refreshToken) {
  const res = await fetch(tokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: CFG.clientId,
      client_secret: CFG.clientSecret
    })
  })
  if (res.status !== 200) {
    throw new Error('refresh fallo: ' + res.status + '\n' + (await res.text()))
  }
  return res.json()
}
