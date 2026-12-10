"use client";

import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";

export default function CompanySetupPage() {
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function checkMembership() {
      try {
        const supabase = createClient();
        const { data } = await supabase.from("company_memberships").select("company_id").limit(1);
        if (active && data?.length) window.location.replace("/");
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : "Не удалось проверить членство в компании."); }
      finally { if (active) setChecking(false); }
    }
    void checkMembership();
    return () => { active = false; };
  }, []);

  async function createCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const name = String(new FormData(event.currentTarget).get("company") || "").trim();
    try {
      const supabase = createClient();
      const { error: createError } = await supabase.from("companies").insert({ name });
      if (createError) throw createError;
      window.location.assign("/");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Не удалось создать компанию."); setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card">
    <span className="auth-kicker">ПЕРВЫЙ ШАГ</span><h1>Создай компанию</h1>
    <p className="auth-intro">Твоя компания станет отдельным защищённым пространством. Сначала внутри будет только твой аккаунт владельца.</p>
    {checking ? <p className="auth-message">Проверяю доступ…</p> : <form className="auth-form" onSubmit={createCompany}>
      <label>Название компании<input name="company" required minLength={2} maxLength={120} placeholder="Например, Central Asia Logistics" /></label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="auth-submit" disabled={busy}>{busy ? "Создаю…" : "Создать рабочее пространство"}</button>
    </form>}
  </section></main>;
}
