"use client";
import { useEffect, useState } from "react";
import { clienteSupabase } from "@/lib/supabase";
import { Modal } from "./ui";

/** Activar la verificación en dos pasos (TOTP) para la propia cuenta. */
export default function Seguridad({ demo, onCerrar }: { demo: boolean; onCerrar: () => void }) {
  const [activa, setActiva] = useState<boolean | null>(demo ? false : null);
  const [alta, setAlta] = useState<{ id: string; qr: string; secreto: string; uri: string } | null>(null);
  const [codigo, setCodigo] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (demo) return;
    clienteSupabase().auth.mfa.listFactors().then(({ data, error }) =>
      error ? setError(error.message) : setActiva((data?.totp.length ?? 0) > 0));
  }, [demo]);

  async function empezar() {
    setError("");
    const sb = clienteSupabase();
    const { data: factores } = await sb.auth.mfa.listFactors();
    for (const f of factores?.all ?? []) if (f.status === "unverified") await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp" });
    if (error) return setError(error.message);
    setAlta({ id: data.id, qr: data.totp.qr_code, secreto: data.totp.secret, uri: data.totp.uri });
  }

  async function verificar(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await clienteSupabase().auth.mfa.challengeAndVerify({ factorId: alta!.id, code: codigo.trim() });
    if (error) return setError("Ese código no es válido. Prueba con el siguiente que muestre la aplicación.");
    setAlta(null);
    setActiva(true);
  }

  return (
    <Modal titulo="Verificación en dos pasos" onCerrar={onCerrar}>
      {demo ? <p>En la demostración no hay cuentas. Con tu Supabase conectado, aquí cada persona activa su segundo factor.</p>
        : activa ? <p>Tu cuenta ya pide un código además de la contraseña.</p>
        : alta ? (
          <form onSubmit={verificar}>
            <p>Escanea el código con tu aplicación de autenticación. Si usas este mismo teléfono, <a className="enlace" href={alta.uri}>ábrela desde aquí</a> o copia la clave.</p>
            <img className="qr" src={alta.qr} alt="Código QR para la aplicación de autenticación" />
            <p className="clave">{alta.secreto}</p>
            <label className="campo"><span>Código de 6 números</span>
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value)} />
            </label>
            <button className="boton principal">Activar</button>
          </form>
        ) : (
          <>
            <p>Añade un código de tu teléfono al entrar. Necesitas una aplicación como Google Authenticator o la app Contraseñas del iPhone.</p>
            <button className="boton principal" onClick={empezar} disabled={activa === null}>Activar verificación</button>
          </>
        )}
      {error && <p className="aviso error" role="alert">{error}</p>}
    </Modal>
  );
}
