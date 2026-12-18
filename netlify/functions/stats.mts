import { getStore } from "@netlify/blobs"
import type { Config, Context } from "@netlify/functions"

// Private numbers page for the site owner: /stats?k=<STATS_KEY>
const DAYS = 30
const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(d)
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const same = (a: string, b: string) => {
  if (a.length !== b.length) return false
  let x = 0
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return x === 0
}

type Counts = Record<string, Record<string, number>>

const NAMES: Record<string, Record<string, string>> = {
  visit: { direct: "ישיר (קישור שנשלח, וואטסאפ, הקלדה)" },
  device: { mobile: "נייד", desktop: "מחשב" },
  who: { new: "מבקרים חדשים", back: "מבקרים חוזרים" },
  wa: { float: "הכפתור הצף", "calc-ask": "\"יש משהו שלא שאלנו?\" במחשבון", "calc-result": "שליחת תוצאת המחשבון", page: "קישור בדף" },
  open: { gallery: "גלריה", events: "אירועים" },
  "calc-type": { wedding: "חתונה", corp: "אירוע חברה", party: "מסיבה", bday: "יום הולדת" },
}

export default async (req: Request, _context: Context) => {
  const url = new URL(req.url)
  const key = Netlify.env.get("STATS_KEY") ?? ""
  if (!key || !same(url.searchParams.get("k") ?? "", key)) {
    return new Response("Not found", { status: 404 })
  }

  const store = getStore("stats")
  const now = Date.now()
  const days = Array.from({ length: DAYS }, (_, i) => dayOf(new Date(now - i * 86400000)))
  const lists = await Promise.all(days.map((d) => store.list({ prefix: `ev/${d}/` })))

  // perDay[i][event][label] = count, i = 0 is today
  const perDay: Counts[] = lists.map(({ blobs }) => {
    const c: Counts = {}
    for (const { key: k } of blobs) {
      const [, , event, label] = k.split("/")
      c[event] ??= {}
      c[event][label] = (c[event][label] ?? 0) + 1
    }
    return c
  })
  const sum = (from: number, to: number, event: string, label?: string) => {
    let n = 0
    for (let i = from; i < to; i++) {
      const e = perDay[i][event]
      if (!e) continue
      n += label ? (e[label] ?? 0) : Object.values(e).reduce((a, b) => a + b, 0)
    }
    return n
  }
  const breakdown = (event: string) => {
    const t: Record<string, number> = {}
    for (const d of perDay) for (const [l, n] of Object.entries(d[event] ?? {})) t[l] = (t[l] ?? 0) + n
    return Object.entries(t).sort((a, b) => b[1] - a[1])
  }

  const rows: [string, (a: number, b: number) => number][] = [
    ["כניסות לאתר", (a, b) => sum(a, b, "visit")],
    ["לחיצות על וואטסאפ", (a, b) => sum(a, b, "wa")],
    ["לחיצות על הטלפון", (a, b) => sum(a, b, "tel")],
    ["לחיצות על אינסטגרם", (a, b) => sum(a, b, "ig")],
    ["פתחו את המחשבון", (a, b) => sum(a, b, "calc", "open")],
    ["סיימו את המחשבון", (a, b) => sum(a, b, "calc", "done")],
  ]
  const main = rows
    .map(([t, f]) => `<tr><th>${t}</th><td>${f(0, 1)}</td><td>${f(0, 7)}</td><td>${f(0, DAYS)}</td></tr>`)
    .join("")

  const list = (title: string, event: string, empty: string) => {
    const b = breakdown(event)
    const body = b.length
      ? b.map(([l, n]) => `<li><span>${esc(NAMES[event]?.[l] ?? l)}</span><b>${n}</b></li>`).join("")
      : `<li class="e">${empty}</li>`
    return `<section><h2>${title}</h2><ul>${body}</ul></section>`
  }

  // calculator leads (newest first, last 30 days)
  const leadStore = getStore("leads")
  const leadKeys = (await Promise.all(days.map((d) => leadStore.list({ prefix: `lead/${d}/` })))).flatMap((l) => l.blobs.map((x) => x.key))
  const leads = (await Promise.all(leadKeys.slice(-200).map((k) => leadStore.get(k, { type: "json" }))))
    .filter(Boolean)
    .sort((a: any, b: any) => (a.t < b.t ? 1 : -1)) as { t: string; phone: string; summary: string; bottles: string }[]
  const when = (t: string) => new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(t))
  const leadsHtml = leads.length
    ? leads.map((l) => `<li class="ld"><span><a href="tel:${esc(l.phone)}" dir="ltr">${esc(l.phone)}</a> · <small>${esc(when(l.t))}</small><br><small>${esc(l.summary)}${l.bottles ? " · בקבוקים: " + esc(l.bottles) : ""}</small></span><a class="w" href="https://wa.me/972${esc(l.phone.slice(1))}" target="_blank" rel="noopener">וואטסאפ</a></li>`).join("")
    : `<li class="e">עדיין לא השאירו מספר במחשבון.</li>`

  const max = Math.max(1, ...perDay.map((_, i) => sum(i, i + 1, "visit")))
  const chart = days
    .map((d, i) => {
      const v = sum(i, i + 1, "visit")
      return `<li><span>${d.slice(8)}.${d.slice(5, 7)}</span><i style="width:${Math.round((v / max) * 100)}%"></i><b>${v}</b></li>`
    })
    .join("")

  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>KICK | נתוני האתר</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#F3EEE4;color:#17161C;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Arial,sans-serif}
main{max-width:880px;margin:0 auto;padding:28px 18px 60px}h1{font-size:28px;margin:0 0 4px}h1 em{font-style:normal;color:#E2622B}
p.s{margin:0 0 22px;color:#6b665e;font-size:14px}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:14px;overflow:hidden}
th,td{padding:12px 14px;text-align:right;border-bottom:1px solid #eee6d8}thead th{font-size:13px;color:#6b665e;font-weight:600}
tbody th{font-weight:500}td{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}tr:last-child th,tr:last-child td{border-bottom:0}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:14px;margin-top:14px}
section{background:#fff;border-radius:14px;padding:16px 18px}h2{font-size:15px;margin:0 0 8px;color:#E2622B}
ul{list-style:none;margin:0;padding:0}li{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid #f1ebdf;font-size:15px}li:last-child{border:0}
li span{overflow-wrap:anywhere}li.e{color:#8a857c;font-size:14px}
.ch li{align-items:center;border:0;padding:3px 0;font-size:13px}.ch span{width:44px;color:#6b665e;flex:none}.ch i{height:10px;background:#E2622B;border-radius:5px;min-width:2px;margin-inline-end:auto}.ch b{width:34px;text-align:left;flex:none}
.mk input{width:100%;padding:11px 12px;border:1px solid #d9d0c0;border-radius:10px;font:inherit;margin:6px 0}
.mk code{display:block;direction:ltr;text-align:left;background:#F3EEE4;border-radius:10px;padding:10px 12px;font-size:13px;overflow-wrap:anywhere;margin:6px 0}
button{font:inherit;background:#17161C;color:#fff;border:0;border-radius:10px;padding:10px 16px;cursor:pointer}
.note{font-size:13px;color:#6b665e;margin-top:8px}
li.ld{align-items:center}li.ld small{color:#6b665e;font-size:13px}li.ld a{color:#17161C;font-weight:700}li.ld a.w{background:#25D366;color:#fff;border-radius:99px;padding:6px 12px;font-size:13px;flex:none;text-decoration:none}
</style></head><body><main>
<h1>KICK <em>נתוני האתר</em></h1>
<p class="s">הנתונים מתעדכנים בכל רענון של הדף. הספירה התחילה ביום שהדף הזה עלה.</p>
<table><thead><tr><th></th><th>היום</th><th>7 ימים</th><th>30 יום</th></tr></thead><tbody>${main}</tbody></table>
<section style="margin-top:14px"><h2>לידים מהמחשבון (${leads.length})</h2><ul>${leadsHtml}</ul></section>
<div class="g">
<section class="mk"><h2>קישור אישי ללקוח</h2><div class="note" style="margin:0">כתבו שם קצר, שלחו ללקוח את הקישור שנוצר, וכאן למטה תראו אם הוא נפתח.</div><input id="nm" placeholder="לדוגמה: dana-wedding" autocomplete="off"><code id="lk"></code><button id="cp" type="button">העתקת הקישור</button></section>
${list("קישורים אישיים שנפתחו", "tag", "עדיין לא נפתח קישור אישי.")}
${list("מאיפה הגיעו", "visit", "עדיין אין כניסות.")}
${list("לחיצות וואטסאפ לפי מקום", "wa", "עדיין אין לחיצות.")}
${list("סוג האירוע במחשבון", "calc-type", "עדיין לא סיימו את המחשבון.")}
${list("דפים שנפתחו", "open", "עדיין לא נפתחו.")}
${list("מכשירים", "device", "עדיין אין נתונים.")}
${list("חדשים וחוזרים", "who", "עדיין אין נתונים.")}
</div>
<section class="ch" style="margin-top:14px"><h2>כניסות לפי יום</h2><ul>${chart}</ul></section>
<p class="note"><span id="mt"></span> <a href="#" id="me"></a></p>
</main><script>
const base=location.origin+'/',nm=document.getElementById('nm'),lk=document.getElementById('lk'),me=document.getElementById('me');
const mk=()=>{const t=nm.value.trim().toLowerCase().replace(/\\s+/g,'-').replace(/[^\\p{L}\\p{N}_-]/gu,'').slice(0,24);lk.textContent=t?base+'?s='+t:base};nm.oninput=mk;mk();
document.getElementById('cp').onclick=e=>{navigator.clipboard.writeText(lk.textContent).then(()=>{e.target.textContent='הועתק';setTimeout(()=>e.target.textContent='העתקת הקישור',1500)})};
const get=()=>{try{return localStorage.getItem('kick_me')}catch(e){return null}};
if(get()===null){try{localStorage.setItem('kick_me','1')}catch(e){}}
const mt=document.getElementById('mt'),draw=()=>{const off=get()==='1';mt.textContent=off?'הכניסות שלך מהמכשיר הזה לא נספרות, כדי שהמספרים יראו רק לקוחות.':'הכניסות שלך מהמכשיר הזה נספרות.';me.textContent=off?'לספור גם אותי':'לא לספור אותי'};draw();
me.onclick=e=>{e.preventDefault();try{localStorage.setItem('kick_me',get()==='1'?'0':'1')}catch(x){}draw()};
</script></body></html>`

  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  })
}

export const config: Config = { path: "/stats", method: "GET" }
