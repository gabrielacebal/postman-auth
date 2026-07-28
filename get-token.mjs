// CLI: imprime un access_token nuevo replicando la collection de Postman.
//
//   node get-token.mjs            -> token + logs de progreso (logs en stderr)
//   node get-token.mjs --set-ls   -> imprime el snippet localStorage.setItem(...)
//   node get-token.mjs --raw      -> SOLO el token (para pipes)
//
// El token caduca a los 5 min. Para no regenerarlo a mano, usa token-server.mjs.

import { fullLogin } from './keycloak-flow.mjs'

const args = process.argv.slice(2)
const log = (m) => console.error(m)

try {
  const json = await fullLogin({ log })
  const token = json.access_token
  log(`(expira en ${json.expires_in}s)`)

  if (args.includes('--raw')) {
    process.stdout.write(token)
  } else if (args.includes('--set-ls')) {
    console.log(`\nlocalStorage.setItem('rec_local_token', '${token}')`)
  } else {
    console.log('\n' + token)
  }
} catch (e) {
  console.error('\nERROR:', e.message)
  process.exit(1)
}
