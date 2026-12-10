"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { hasSupabaseConfig } from "@/lib/supabase/config";

export default function LoginPage() {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setMessage(""); setBusy(true);
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") || "").trim();
    const password = String(data.get("password") || "");
    try {
      const supabase = createClient();
      if (register) {
        const { data: result, error: authError } = await supabase.auth.signUp({
          email, password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/setup` },
        });
        if (authError) throw authError;
        if (result.session) window.location.assign("/setup");
        else setMessage("Проверь почту и подтверди адрес. Затем войди — мы предложим создать компанию.");
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
        window.location.assign("/setup");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось выполнить вход. Попробуй ещё раз.");
    } finally { setBusy(false); }
  }

  return <main className="auth-shell"><section className="auth-card">
    <Link className="auth-brand" href="/"><span className="brand-mark" aria-hidden="true"><span /><span /><span /></span><strong>dispa<span>trix</span></strong></Link>
    <span className="auth-kicker">INTELLIGENT LOGISTICS MANAGEMENT</span>
    <h1>{register ? "Создай рабочее пространство" : "С возвращением"}</h1>
    <p className="auth-intro">{register ? "Создай защищённый аккаунт Dispatrix для своей логистической команды." : "Войди, чтобы продолжить работу с перевозками компании."}</p>
    {!hasSupabaseConfig ? <div className="auth-notice"><strong>Авторизация ещё не подключена</strong><p>Сначала добавь URL проекта Supabase и publishable key в локальный файл <code>.env.local</code>. Пока можно продолжить работу в демо-режиме.</p><Link className="auth-submit" href="/">Открыть демо →</Link></div> : <form className="auth-form" onSubmit={submit}>
      <label>Email<input type="email" name="email" autoComplete="email" required placeholder="you@company.com" /></label>
      <label>Пароль<input type="password" name="password" autoComplete={register ? "new-password" : "current-password"} minLength={8} required placeholder="Не менее 8 символов" /></label>
      {error && <p className="auth-error" role="alert">{error}</p>}{message && <p className="auth-message" role="status">{message}</p>}
      <button className="auth-submit" disabled={busy}>{busy ? "Подожди…" : register ? "Создать аккаунт" : "Войти"}</button>
      <button className="auth-switch" type="button" onClick={() => { setRegister(!register); setError(""); setMessage(""); }}>{register ? "Уже есть аккаунт? Войти" : "Новая команда? Создать аккаунт"}</button>
    </form>}
    <footer>Данные компании доступны только её участникам. Роль и доступ проверяются базой данных.</footer>
  </section></main>;
}
