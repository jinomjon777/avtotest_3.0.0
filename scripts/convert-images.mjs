// public/images/*.png → *.webp (bir xil nom). Savol rasmlari sayt kodida .webp sifatida so'raladi;
// .png asl nusxalar ochiq turgan eski sahifalar uchun qoldiriladi.
// Faqat yangi yoki o'zgargan PNG qayta o'giriladi — build'da har safar ishga tushirish arzon.
//   node scripts/convert-images.mjs
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "images");
const QUALITY = 82;

const files = (await readdir(DIR)).filter((f) => f.toLowerCase().endsWith(".png"));
let converted = 0;
let before = 0;
let after = 0;

for (const f of files) {
  const src = path.join(DIR, f);
  const dst = src.replace(/\.png$/i, ".webp");
  const s = await stat(src);
  const d = await stat(dst).catch(() => null);
  if (d && d.mtimeMs >= s.mtimeMs) continue;
  const info = await sharp(src).webp({ quality: QUALITY, effort: 6 }).toFile(dst);
  converted++;
  before += s.size;
  after += info.size;
}

console.log(
  converted
    ? `rasmlar: ${converted} ta PNG → WebP, ${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB`
    : `rasmlar: ${files.length} ta PNG — WebP nusxalari yangi`,
);