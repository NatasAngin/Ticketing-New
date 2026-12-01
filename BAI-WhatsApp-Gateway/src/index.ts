import makeWASocket, { createAuthenticationState } from '@oxidezap/baileyrs/host'
import type { HostWASocket } from '@oxidezap/baileyrs/host'
import wasm from './bridge.wasm'
import { initSync } from '@oxidezap/whatsapp-rust-bridge/host'
import { DurableObject } from 'cloudflare:workers'
import { createStore } from './persistence.ts'
import QRCode from 'qrcode'

type BotStatus = { state: 'stopped' | 'connecting' | 'waiting_for_qr' | 'connected' | 'logged_out' | 'closed'; qr?: string; error?: string }
interface Env {
  BOT: DurableObjectNamespace<Bot>
  ADMIN_TOKEN: string
  RECIPIENTS: string
  ASSETS: Fetcher
}
const RETRY_MS = 60_000
const HEALTH_ALARM_MS = 5 * 60_000

export class Bot extends DurableObject<Env> {
  private socket?: HostWASocket
  private status: BotStatus = { state: 'stopped' }
  private starting?: Promise<void>

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/start' && request.method === 'POST') {
      await this.start(true)
      return Response.json(this.status)
    }
    if (url.pathname === '/status' && request.method === 'GET') {
      if (!this.socket && this.status.state !== 'waiting_for_qr' && this.status.state !== 'connecting') {
        await this.start(false)
      }
      return Response.json(this.status)
    }
    if (url.pathname === '/send' && request.method === 'POST') {
      const data = await request.json() as { to?: string; text?: string }
      const to = String(data.to || '').replace(/\D/g, '')
      const message = String(data.text || '').trim()
      if (!/^\d{8,15}$/.test(to) || !message || message.length > 1500) {
        return Response.json({ ok: false, error: 'Nomor atau pesan tidak valid.' }, { status: 400 })
      }
      if (!this.socket || this.status.state !== 'connected') {
        return Response.json({ ok: false, error: 'WhatsApp belum terhubung.' }, { status: 503 })
      }
      await this.socket.sendMessage(`${to}@s.whatsapp.net`, { text: message })
      return Response.json({ ok: true })
    }
    return new Response('Not found', { status: 404 })
  }

  async alarm(): Promise<void> {
    try {
      if (!this.socket || this.status.state !== 'connected') await this.start(false)
    } catch (error) {
      console.error('Reconnect attempt failed', JSON.stringify({ errorClass: error instanceof Error ? error.name : typeof error }))
    }
    await this.ctx.storage.setAlarm(Date.now() + (this.socket ? HEALTH_ALARM_MS : RETRY_MS))
  }

  private async start(allowPairing: boolean): Promise<void> {
    if (this.socket) return
    if (this.starting) return this.starting
    const attempt = this.openSocket(allowPairing)
    this.starting = attempt
    try { await attempt } finally { if (this.starting === attempt) this.starting = undefined }
  }

  private async openSocket(allowPairing: boolean): Promise<void> {
    initSync({ module: wasm })
    const auth = await createAuthenticationState(createStore(this.ctx.storage))
    if (!allowPairing && !auth.creds.registered) {
      this.status = { state: 'stopped' }
      await this.ctx.storage.setAlarm(Date.now() + HEALTH_ALARM_MS)
      return
    }
    const socket = makeWASocket({ auth, version: [2, 3000, 1043857760], logger: undefined })
    this.socket = socket
    socket.ev.on('connection.update', async ({ connection, qr, lastDisconnect }) => {
      if (qr) this.status = { state: 'waiting_for_qr', qr }
      else if (connection === 'open') {
        this.status = { state: 'connected' }
        await this.ctx.storage.setAlarm(Date.now() + HEALTH_ALARM_MS)
      } else if (connection === 'connecting') this.status = { state: 'connecting' }
      else if (connection === 'close') {
        const code = (lastDisconnect?.error as (Error & { output?: { statusCode?: number } }) | undefined)?.output?.statusCode
        this.socket = undefined
        if (code === 401) {
          this.status = { state: 'logged_out' }
          await this.ctx.storage.deleteAll()
        } else {
          this.status = { state: 'closed', error: 'Koneksi WhatsApp terputus.' }
          await this.ctx.storage.setAlarm(Date.now() + RETRY_MS)
        }
      }
    })
    // Intentionally do not subscribe to incoming message events.
    this.status = { state: 'connecting' }
    await this.ctx.storage.setAlarm(Date.now() + HEALTH_ALARM_MS)
  }
}

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } })
const authorized = (request: Request, env: Env) => !!env.ADMIN_TOKEN && request.headers.get('authorization') === `Bearer ${env.ADMIN_TOKEN}`

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    if (!authorized(request, env)) return json({ ok: false, error: 'Unauthorized' }, env.ADMIN_TOKEN ? 401 : 503)
    const id = env.BOT.idFromName('bai-personal-whatsapp')
    const stub = env.BOT.get(id)
    if (url.pathname === '/api/start' && request.method === 'POST') return stub.fetch('https://bot/start', { method: 'POST' })
    if (url.pathname === '/api/status' && request.method === 'GET') {
      const response = await stub.fetch('https://bot/status')
      const state = await response.json() as BotStatus
      if (state.qr) {
        const qrImage = await QRCode.toDataURL(state.qr, { width: 300, margin: 2 })
        return json({ ...state, qrImage })
      }
      return json(state)
    }
    if (url.pathname === '/api/send' && request.method === 'POST') {
      let data: { to?: string; text?: string }
      try { data = await request.json() as { to?: string; text?: string } } catch { return json({ ok: false, error: 'JSON tidak valid.' }, 400) }
      const allowed = (() => { try { return JSON.parse(env.RECIPIENTS || '[]') as string[] } catch { return [] } })()
      const to = String(data.to || '').replace(/\D/g, '')
      if (!Array.isArray(allowed) || !allowed.map(x => String(x).replace(/\D/g, '')).includes(to)) {
        return json({ ok: false, error: 'Nomor tujuan belum masuk daftar penerima yang diizinkan.' }, 403)
      }
      return stub.fetch('https://bot/send', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to, text: data.text }) })
    }
    return json({ ok: false, error: 'Endpoint tidak ditemukan.' }, 404)
  }
} satisfies ExportedHandler<Env>
