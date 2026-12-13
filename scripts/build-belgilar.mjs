// Yo'l belgilari: scripts/source/belgilar.html (saqlangan sahifa) → public/data/belgilar.json.
// Avval sayt shu 336 KB HTML'ni har ochilishda yuklab, brauzerda DOMParser bilan ajratardi; HTML esa
// public/ da ochiq turardi (boshqa saytning belgilashi va inline skriptlari bilan). Endi build paytida
// faqat kerakli ma'lumot ({title, items:[{src,title}]}) chiqariladi.
//   node scripts/build-belgilar.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "scripts", "source", "belgilar.html");
const OUT = path.join(ROOT, "public", "data", "belgilar.json");

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»" };
const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
const text = (html) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decode(m[2] ?? m[3] ?? "") : null;
};

const html = (await readFile(SRC, "utf8")).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");

// Hujjat tartibida: .categories-header (guruh sarlavhasi) va .dez-box (belgi kartasi)
const marks = [];
const re = /<([a-z0-9]+)\b[^>]*\bclass\s*=\s*"([^"]*)"[^>]*>/gi;
for (let m; (m = re.exec(html)); ) {
  const cls = m[2].split(/\s+/);
  if (cls.includes("categories-header")) marks.push({ kind: "header", tag: m[1].toLowerCase(), start: m.index, open: m[0] });
  else if (cls.includes("dez-box")) marks.push({ kind: "box", tag: m[1].toLowerCase(), start: m.index, open: m[0] });
}

const groups = [];
const seen = new Set();
let current = null;
marks.forEach((mk, i) => {
  const end = i + 1 < marks.length ? marks[i + 1].start : html.length;
  const chunk = html.slice(mk.start, end);
  if (mk.kind === "header") {
    const close = chunk.search(new RegExp(`</${mk.tag}>`, "i"));
    current = { title: text(close > 0 ? chunk.slice(0, close) : chunk), items: [] };
    groups.push(current);
    return;
  }
  const img = /<img\b[^>]*>/i.exec(chunk)?.[0];
  if (!img) return;
  const file = (attr(img, "src") ?? "").split("/").pop();
  if (!file || seen.has(file)) return;
  seen.add(file);
  const nameEl = /<([a-z0-9]+)\b[^>]*\bid\s*=\s*"prodname"[^>]*>([\s\S]*?)<\/\1>/i.exec(chunk);
  const title = (nameEl && text(nameEl[2])) || attr(img, "title") || attr(img, "alt") || file;
  if (!current) { current = { title: "Barcha belgilar", items: [] }; groups.push(current); }
  current.items.push({ src: `/belgilar/${file}`, title });
});

await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(groups) + "\n");
console.log(`belgilar: ${groups.length} ta guruh, ${seen.size} ta belgi → public/data/belgilar.json`);