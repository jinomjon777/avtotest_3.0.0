import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Shield, Eye, EyeOff, Lock, User, KeyRound, Smartphone } from "lucide-react";
import { Turnstile, turnstileEnabled, type TurnstileHandle } from "@/components/Turnstile";
import { enrollTotp, mfaStatus, verifyTotp, type TotpEnrollment } from "@/lib/mfa";

const CS = {
  bg: "#0A0B14", card: "#16172a", border: "rgba(255,255,255,0.07)",
  accent: "#7C6FFF", accentB: "#00C9C4",
  textPrimary: "#FFFFFF", textSecondary: "rgba(255,255,255,0.55)",
};

type Step = "password" | "mfa_challenge" | "mfa_enroll";

const inputStyle: React.CSSProperties = {
  width: "100%", padding: "12px 14px 12px 42px", background: "rgba(255,255,255,0.05)", border: `1px solid ${CS.border}`,
  borderRadius: 12, color: CS.textPrimary, fontSize: 15, outline: "none", boxSizing: "border-box",
};
const labelStyle: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 600, color: CS.textSecondary, marginBottom: 8 };
const iconStyle: React.CSSProperties = { position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "rgba(255,255,255,0.3)" };

export default function AdminLogin({ onLogin }: { onLogin: (s: boolean) => void }) {
  const [step, setStep]       = useState<Step>("password");
  const [login, setLogin]     = useState("");
  const [parol, setParol]     = useState("");
  const [code, setCode]       = useState("");
  const [show, setShow]       = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState("");
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [enroll, setEnroll]   = useState<TotpEnrollment | null>(null);
  const captchaRef = useRef<TurnstileHandle>(null);

  /** Parol to'g'ri va hisob admin — MFA bosqichiga o'tamiz (yoki allaqachon aal2 bo'lsa kiramiz). */
  const continueToMfa = async () => {
    const status = await mfaStatus();
    if (status === "verified") {
      const { data: { user } } = await supabase.auth.getUser();
      const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: user?.id ?? "", _role: "admin" });
      if (isAdmin) { onLogin(true); return; }
      setError("Bu hisobda admin huquqi yo'q");
      return;
    }
    if (status === "needs_challenge") {
      setStep("mfa_challenge");
      return;
    }
    setEnroll(await enrollTotp());
    setStep("mfa_enroll");
  };

  // Sahifa yangilanganda: parol bilan kirilgan (aal1) admin sessiyasi bo'lsa — to'g'ridan-to'g'ri MFA
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const { data: candidate } = await supabase.rpc("am_i_admin_candidate");
      if (!cancelled && candidate) await continueToMfa().catch(() => undefined);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- faqat birinchi yuklanishda
  }, []);

  const handlePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (turnstileEnabled && !captcha) { setError("Iltimos, tekshiruvdan o'ting"); return; }
    setLoading(true);
    try {
      // 1) Haqiqiy Supabase Auth orqali kirish (login maydoniga email kiritiladi)
      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: login.trim(),
        password: parol,
        options: { captchaToken: captcha ?? undefined },
      });
      captchaRef.current?.reset();

      if (authErr || !authData.user) {
        setError("Login yoki parol noto'g'ri");
        return;
      }

      // 2) Hisob admin rolidami (MFA'gacha bo'lgan tekshiruv — faqat o'zi uchun)
      const { data: candidate, error: roleErr } = await supabase.rpc("am_i_admin_candidate");
      if (roleErr || !candidate) {
        await supabase.auth.signOut({ scope: "local" });
        setError("Bu hisobda admin huquqi yo'q");
        return;
      }

      // 3) Ikki bosqichli tasdiqlash
      await continueToMfa();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xatolik yuz berdi. Qayta urinib ko'ring.");
    } finally {
      setLoading(false);
    }
  };

  const handleCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await verifyTotp(code, step === "mfa_enroll" ? enroll?.factorId : undefined);
      setCode("");
      await continueToMfa();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kod noto'g'ri");
    } finally {
      setLoading(false);
    }
  };

  const cancelMfa = async () => {
    await supabase.auth.signOut({ scope: "local" });
    setStep("password"); setCode(""); setEnroll(null); setError(""); setParol("");
  };

  const submitBtn = (label: string, Icon: typeof Shield) => (
    <button
      type="submit"
      disabled={loading}
      style={{ width: "100%", padding: "13px 0", borderRadius: 12, border: "none", background: `linear-gradient(135deg, ${CS.accent}, ${CS.accentB})`, color: "#fff", fontWeight: 700, fontSize: 15, cursor: loading ? "not-allowed" : "pointer", opacity: loading ? 0.7 : 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
    >
      {loading ? (
        <><div style={{ width: 18, height: 18, border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff", borderRadius: "50%", animation: "spin 0.8s linear infinite" }} /> Tekshirilmoqda...</>
      ) : (
        <><Icon size={16} /> {label}</>
      )}
    </button>
  );

  const errorBox = error && (
    <div style={{ background: "rgba(255,95,109,0.12)", border: "1px solid rgba(255,95,109,0.3)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13, color: "#FF5F6D" }}>
      {error}
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: CS.bg, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} input::placeholder{color:rgba(255,255,255,0.25)}`}</style>

      <div style={{ width: "100%", maxWidth: 400 }}>
        <div style={{ textAlign: "center", marginBottom: 40 }}>
          <div style={{ width: 64, height: 64, borderRadius: 20, background: `linear-gradient(135deg, ${CS.accent}, ${CS.accentB})`, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
            <Shield size={30} color="#fff" />
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: CS.textPrimary }}>Admin Panel</h1>
          <p style={{ margin: "6px 0 0", fontSize: 14, color: CS.textSecondary }}>
            {step === "password" ? "Avtotest boshqaruv tizimi" : "Ikki bosqichli tasdiqlash"}
          </p>
        </div>

        <div style={{ background: CS.card, border: `1px solid ${CS.border}`, borderRadius: 20, padding: "32px 28px" }}>
          {step === "password" ? (
            <form onSubmit={handlePassword}>
              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Login</label>
                <div style={{ position: "relative" }}>
                  <User size={16} style={iconStyle} />
                  <input type="email" autoComplete="username" value={login} onChange={e => setLogin(e.target.value)} placeholder="Email" required style={inputStyle} />
                </div>
              </div>

              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Parol</label>
                <div style={{ position: "relative" }}>
                  <Lock size={16} style={iconStyle} />
                  <input
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    value={parol}
                    onChange={e => setParol(e.target.value)}
                    placeholder="••••••••"
                    required
                    style={{ ...inputStyle, padding: "12px 44px 12px 42px" }}
                  />
                  <button type="button" onClick={() => setShow(!show)} style={{ position: "absolute", right: 14, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: "rgba(255,255,255,0.3)", display: "flex" }}>
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <Turnstile ref={captchaRef} onToken={setCaptcha} theme="dark" className="mb-4" />
              {errorBox}
              {submitBtn("Kirish", Shield)}
            </form>
          ) : (
            <form onSubmit={handleCode}>
              {step === "mfa_enroll" && enroll && (
                <div style={{ marginBottom: 20, fontSize: 13, color: CS.textSecondary, lineHeight: 1.5 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, color: CS.textPrimary, fontWeight: 700, marginBottom: 8 }}>
                    <Smartphone size={16} /> Autentifikatorni ulang
                  </div>
                  Google Authenticator, Microsoft Authenticator yoki 1Password ilovasida QR kodni skanerlang.
                  Keyin ilova ko'rsatgan 6 xonali kodni kiriting.
                  <div style={{ background: "#fff", borderRadius: 12, padding: 12, margin: "14px auto", width: 196 }}>
                    <img src={enroll.qrCode} alt="TOTP QR kod" width={172} height={172} style={{ display: "block" }} />
                  </div>
                  <div style={{ fontSize: 12, wordBreak: "break-all" }}>
                    Qo'lda kiritish kaliti: <code style={{ color: CS.textPrimary }}>{enroll.secret}</code>
                  </div>
                </div>
              )}

              <div style={{ marginBottom: 20 }}>
                <label style={labelStyle}>Autentifikator kodi</label>
                <div style={{ position: "relative" }}>
                  <KeyRound size={16} style={iconStyle} />
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={7}
                    value={code}
                    onChange={e => setCode(e.target.value.replace(/[^\d ]/g, ""))}
                    placeholder="123 456"
                    required
                    autoFocus
                    style={{ ...inputStyle, letterSpacing: 4 }}
                  />
                </div>
              </div>

              {errorBox}
              {submitBtn("Tasdiqlash", KeyRound)}
              <button type="button" onClick={cancelMfa} style={{ width: "100%", marginTop: 12, padding: "10px 0", background: "none", border: "none", color: CS.textSecondary, fontSize: 13, cursor: "pointer" }}>
                Bekor qilish
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}