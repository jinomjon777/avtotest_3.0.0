import { createRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import App from "./App.tsx";
import "./index.css";

// Yangi deploydan keyin, brauzerda ochiq turgan eski sahifa endi mavjud
// bo'lmagan (eski hash nomli) JS bo'lagini so'rashi mumkin — bu "Failed to
// fetch dynamically imported module" xatosiga olib keladi. Bunday holatda
// sahifani avtomatik qayta yuklaymiz — foydalanuvchi hech narsa qilmasdan
// eng yangi versiyani oladi. Cheksiz aylanishning oldini olish uchun bayroq qo'yiladi va
// sahifa qayta yuklangach 10 soniya xatosiz ishlasa olib tashlanadi — keyingi deploylarda ham
// avtomatik qayta yuklash ishlaydi (avval bayroq sessiya oxirigacha qolardi).
const RELOAD_KEY = "reloaded-after-chunk-error";
window.addEventListener("vite:preloadError", () => {
  if (!sessionStorage.getItem(RELOAD_KEY)) {
    sessionStorage.setItem(RELOAD_KEY, "1");
    window.location.reload();
  }
});
window.setTimeout(() => {
  try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* sessionStorage yopiq bo'lishi mumkin */ }
}, 10_000);

createRoot(document.getElementById("root")!).render(
  <HelmetProvider>
    <App />
  </HelmetProvider>
);