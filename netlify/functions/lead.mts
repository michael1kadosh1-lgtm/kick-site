import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"

// Calculator leads: the phone number a visitor types to see the result,
// with the answers they gave. Stored privately in Netlify Blobs (store "leads"),
// shown only on the owner's /stats page.
const BOT = /bot|crawl|spider|preview|headless|lighthouse|monitor/i
const PHONE = /^0\d{8,9}$/

export const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(d)
const text = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n)

export default async (req: Request, _context: Context) => {
  const none = new Response(null, { status: 204 })
  if (BOT.test(req.headers.get("user-agent") ?? "")) return none
  let body: { p?: unknown; s?: unknown; b?: unknown }
  try {
    body = JSON.parse((await req.text()).slice(0, 2000))
  } catch {
    return none
  }
  const phone = text(body.p, 12).replace(/\D/g, "")
  if (!PHONE.test(phone)) return none
  const now = new Date()
  const id = now.getTime().toString(36) + Math.random().toString(36).slice(2, 6)
  await getStore("leads").setJSON(`lead/${dayOf(now)}/${id}`, {
    t: now.toISOString(),
    phone,
    summary: text(body.s, 600),
    bottles: text(body.b, 400),
  })
  return none
}

export const config: Config = { path: "/lead", method: "POST" }
