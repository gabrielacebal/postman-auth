// Token-server local: mantiene un access_token valido y lo sirve al front.
// El front (en local) lo pide a http://localhost:8099/token y lo cachea.
// Estrategia: cachea el token; cuando esta por vencer usa refresh_token
// (rapido) y si el refresh tambien vencio, hace login completo.
//
//   node token-server.mjs
//
// Config: KC_TOKEN_PORT (default 8099). Credenciales: postman-auth/.env

import { createServer } from 'node:http'
import { fullLogin, refresh } from './keycloak-flow.mjs'

const PORT = Number(process.env.KC_TOKEN_PORT || 8099)
const SKEW_MS = 30_000 // margen para no servir un token a punto de vencer

const cache = { accessToken: null, accessExp: 0, refreshToken: null, refreshExp: 0 }
let inflight = null

function setCache(json) {
  const now = Date.now()
  cache.accessToken = json.access_token
  cache.accessExp = now + (json.expires_in ?? 0) * 1000
  if (json.refresh_token) {
    cache.refreshToken = json.refresh_token
    cache.refreshExp = now + (json.refresh_expires_in ?? 0) * 1000
  }
}

async function regenerate() {
  const now = Date.now()
  // refresh si sigue vivo
  if (cache.refreshToken && now < cache.refreshExp - SKEW_MS) {
    try {
      console.log('[token-server] refrescando token...')
      setCache(await refresh(cache.refreshToken))
      return
    } catch (e) {
      console.log('[token-server] refresh fallo, login completo:', e.message.split('\n')[0])
    }
  }
  console.log('[token-server] login completo...')
  setCache(await fullLogin({ log: (m) => console.log('[token-server]', m) }))
}

async function getValidToken() {
  if (cache.accessToken && Date.now() < cache.accessExp - SKEW_MS) {
    return cache.accessToken
  }
  if (!inflight) {
    inflight = regenerate().finally(() => { inflight = null })
  }
  await inflight
  return cache.accessToken
}

const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.writeHead(204).end()
    return
  }

  const url = new URL(req.url, `http://localhost:${PORT}`)

  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, hasToken: !!cache.accessToken }))
    return
  }

  if (url.pathname === '/token') {
    try {
      const token = await getValidToken()
      const expiresIn = Math.max(0, Math.floor((cache.accessExp - Date.now()) / 1000))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ access_token: token, expires_in: expiresIn }))
    } catch (e) {
      console.error('[token-server] ERROR:', e.message)
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: e.message }))
    }
    return
  }

  res.writeHead(404).end()
})

server.listen(PORT, () => {
  console.log(`[token-server] escuchando en http://localhost:${PORT}/token`)
  console.log('[token-server] el front local lo consume automaticamente; no hace falta pegar nada.')
})
