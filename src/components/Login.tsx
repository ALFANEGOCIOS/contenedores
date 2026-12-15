"use client";
import { useEffect, useState } from "react";
import { CONFIGURADO, clienteSupabase } from "@/lib/supabase";
import { Numero } from "./ui";

export default function Login() {
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [codigo, setCodigo] = useState("");
  const [factor, setFactor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [nuevaClave, setNuevaClave] = useState(false);

  async function segundoPaso() {
    const sb = clienteSupabase();
    const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (data?.nextLevel === "aal2" && data.currentLevel !== "aal2") {
      const { data: f } = await sb.auth.mfa.listFactors();
      setFactor(f?.totp[0]?.id ?? null);
    } else window.location.assign("/");
  }

  useEffect(() => {
    if (!CONFIGURADO) return;
    if (new URLSearchParams(location.search).get("motivo") === "inactivo") setError("Tu cuenta está desactivada. Habla con quien administra el sistema.");
    // Se lee antes de crear el cliente, que puede limpiar la dirección.
    const enlace = new URLSearchParams(location.hash.slice(1));
    const access_token = enlace.get("access_token"), refresh_token = enlace.get("refresh_token");
    if (enlace.get("error_description")) setError("Ese enlace ya no sirve. Pide una invitación nueva.");
    const sb = clienteSupabase();
    if (access_token && refresh_token && ["invite", "recovery"].includes(enlace.get("type") ?? "")) {
      history.replaceState(null, "", "/login");
      sb.auth.setSession({ access_token, refresh_token }).then(({ error }) =>
        error ? setError("Ese enlace ya no sirve. Pide una invitación nueva.") : setNuevaClave(true));
    } else sb.auth.getSession().then(({ data }) => { if (data.session) segundoPaso(); });
  }, []);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    if (!CONFIGURADO) return window.location.assign("/");
    setOcupado(true);
    setError("");
    const sb = clienteSupabase();
    try {
      if (nuevaClave) {
        if (clave.length < 10) return setError("Usa al menos 10 caracteres.");
        const { error } = await sb.auth.updateUser({ password: clave });
        if (error) return setError("No se pudo guardar la contraseña. Prueba con otra más larga y distinta.");
        setNuevaClave(false);
        await segundoPaso();
      } else if (factor) {
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor, code: codigo.trim() });
        if (error) return setError("El código no es válido. Espera al siguiente y vuelve a probar.");
        window.location.assign("/");
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: correo.trim(), password: clave });
        if (error) return setError(error.status === 400 ? "El correo o la contraseña no son correctos." : "No se pudo conectar. Revisa tu internet o la VPN.");
        await segundoPaso();
      }
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="login">
      <div className="puerta" aria-hidden><Numero n="CSQU3054383" grande /></div>
      <form onSubmit={entrar}>
        <h1>Control de contenedores</h1>
        {!CONFIGURADO ? (
          <p>Esta instalación todavía no está conectada a Supabase. Puedes recorrerla con datos de ejemplo.</p>
        ) : nuevaClave ? (
          <label className="campo"><span>Crea tu contraseña (mínimo 10 caracteres)</span>
            <input type="password" autoFocus autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} />
          </label>
        ) : factor ? (
          <label className="campo"><span>Código de tu aplicación de autenticación</span>
            <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value)} />
          </label>
        ) : (
          <>
            <label className="campo"><span>Correo</span><input type="email" required autoComplete="username" value={correo} onChange={(e) => setCorreo(e.target.value)} /></label>
            <label className="campo"><span>Contraseña</span><input type="password" required autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} /></label>
          </>
        )}
        {error && <p className="aviso error" role="alert">{error}</p>}
        <button className="boton principal ancho" disabled={ocupado}>
          {!CONFIGURADO ? "Entrar a la demostración" : ocupado ? "Comprobando…" : nuevaClave ? "Guardar contraseña" : factor ? "Verificar" : "Entrar"}
        </button>
        {CONFIGURADO && !factor && !nuevaClave && <p className="tenue">Las cuentas se crean por invitación.</p>}
      </form>
    </div>
  );
}
