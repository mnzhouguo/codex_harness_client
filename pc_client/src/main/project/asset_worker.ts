import { parentPort, workerData } from 'node:worker_threads'
import { TeamClient } from './team_client'

const port = parentPort!
const client = new TeamClient(workerData.base, workerData.space, workerData.token)
client.onExpired = () => port.postMessage({ expired: true })
port.on('message', async ({ id, body, file }) => {
  try {
    const result = await client.transferAsset(body, file)
    port.postMessage({ id, result })
  } catch (e) {
    port.postMessage({ id, error: e instanceof Error ? e.message : String(e) })
  }
})
