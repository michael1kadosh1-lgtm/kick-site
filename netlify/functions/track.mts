import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"

// Visit counter for the KICK site. Stores one tiny record per event:
// day, event name, short label. No cookies, no IP addresses, no personal data.
const EVENTS = new Set(["visit", "device", "who", "tag", "wa", "tel", "ig", "open", "calc", "calc-type"])
const BOT = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|headless|lighthouse|monitor/i

export const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(d)
export const clean = (v: unknown) =>
  String(v ?? "").toLowerCase().replace(/[^\p{L}\p{N}._-]/gu, "").slice(0, 40)

export default async (req: Request, _context: Context) => {
  const none = new Response(null, { status: 204 })
  if (BOT.test(req.headers.get("user-agent") ?? "")) return none
  const raw = (await req.text()).slice(0, 300)
  let body: { e?: unknown; l?: unknown }
  try {
    body = JSON.parse(raw)
  } catch {
    return none
  }
  const event = clean(body.e)
  if (!EVENTS.has(event)) return none
  const label = clean(body.l) || "-"
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  await getStore("stats").set(`ev/${dayOf(new Date())}/${event}/${label}/${id}`, "1")
  return none
}

export const config: Config = { path: "/t", method: "POST" }
