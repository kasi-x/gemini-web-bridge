import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { catalog, piModels, provider } from '../catalog.mjs'

// Account IDs imported into the backend (auth/<id>/storage-state.json). Each gets
// its own provider so requests can be pinned with X-Gemini-Web2API-Account; the
// base provider stays pooled across all accounts.
function accountIds() {
  const dir = join(homedir(), '.gemini-web2api', 'auth')
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && existsSync(join(dir, entry.name, 'storage-state.json')))
      .map(entry => entry.name)
      .filter(id => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id))
      .sort()
  } catch {
    return []
  }
}

export default async pi => {
  const file = join(homedir(), '.gemini-web-bridge', 'config.json')
  if (!existsSync(file)) return
  const { port, token, models } = JSON.parse(readFileSync(file, 'utf8'))
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !token) throw new Error('Invalid bridge configuration.')
  const baseUrl = 'http://127.0.0.1:' + port + '/v1'
  let lastKnown = piModels(models)
  async function refreshModels() {
    // Keep Pi usable offline or while the local gateway restarts.
    const live = await catalog(baseUrl, token, null, 2000, 'no-cache')
      .catch(() => catalog(baseUrl, token, null, 500, 'only-if-cached'))
      .catch(() => null)
    if (live?.models.length) lastKnown = piModels(live.models)
    return lastKnown
  }

  const initial = await refreshModels()
  pi.registerProvider(provider, {
    name: 'Gemini Web', api: 'openai-completions', baseUrl,
    apiKey: token, authHeader: true, models: initial, refreshModels,
  })
  for (const account of accountIds()) {
    pi.registerProvider('gemini-web-' + account, {
      name: 'Gemini Web (' + account + ')', api: 'openai-completions', baseUrl,
      apiKey: token, authHeader: true, models: initial, refreshModels,
      headers: { 'X-Gemini-Web2API-Account': account },
    })
  }
}
