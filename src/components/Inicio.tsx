"use client";
import { useEffect, useState } from "react";
import { repositorioDemo } from "@/lib/demo";
import { repositorioSupabase } from "@/lib/repo-supabase";
import { CONFIGURADO, clienteSupabase } from "@/lib/supabase";
import type { Repositorio } from "@/lib/types";
import App from "./App";

/** Elige de dónde salen los datos. Los permisos reales los impone la base (RLS), no esta pantalla. */
export default function Inicio() {
  const [repo, setRepo] = useState<Repositorio | null>(null);
  useEffect(() => {
    if (!CONFIGURADO) return setRepo(repositorioDemo());
    if (location.hash.includes("access_token") || location.hash.includes("error_description")) return window.location.replace("/login" + location.hash);
    const sb = clienteSupabase();
    (async () => {
      const { data: { session } } = await sb.auth.getSession();
      const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!session || (nivel?.nextLevel === "aal2" && nivel.currentLevel !== "aal2")) window.location.replace("/login");
      else setRepo(repositorioSupabase());
    })();
    const { data } = sb.auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT") window.location.replace("/login"); });
    return () => data.subscription.unsubscribe();
  }, []);
  return repo ? <App repo={repo} /> : <p className="cargando">Cargando…</p>;
}
