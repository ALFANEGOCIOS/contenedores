// Función de Supabase (Edge Function) que envía los correos pendientes del equipo.
// ESTÁ APAGADA: mientras config_notificaciones.correo_activo sea 'false' no se guarda ningún correo pendiente,
// y esta función no está desplegada. Pasos para activarla: ver «Correos» en el README.
//
// Secretos necesarios (se guardan en Supabase, nunca en el código ni en el chat):
//   RESEND_API_KEY      clave de la cuenta de Resend
//   CORREO_REMITENTE    por ejemplo «Control de contenedores <avisos@tudominio.com>» (el dominio debe estar verificado en Resend)
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya existen dentro de las funciones de Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

Deno.serve(async () => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const clave = Deno.env.get("RESEND_API_KEY");
  const remitente = Deno.env.get("CORREO_REMITENTE");
  if (!clave || !remitente) return new Response("Faltan RESEND_API_KEY o CORREO_REMITENTE", { status: 500 });

  const { data: activo } = await sb.from("config_notificaciones").select("valor").eq("clave", "correo_activo").single();
  if (activo?.valor !== "true") return new Response("Correos apagados", { status: 200 });

  const { data: pendientes, error } = await sb.from("correos_pendientes").select("id, asunto, cuerpo").is("enviado_en", null).order("id").limit(20);
  if (error) return new Response(error.message, { status: 500 });
  if (!pendientes?.length) return new Response("Nada pendiente", { status: 200 });

  // Destinatarios: todas las personas activas del equipo.
  const { data: perfiles } = await sb.from("perfiles").select("id").eq("activo", true);
  const activos = new Set((perfiles ?? []).map((p) => p.id));
  const { data: usuarios, error: eu } = await sb.auth.admin.listUsers({ perPage: 1000 });
  if (eu) return new Response(eu.message, { status: 500 });
  const para = (usuarios?.users ?? []).filter((u) => activos.has(u.id) && u.email).map((u) => u.email!);
  if (!para.length) return new Response("No hay destinatarios", { status: 200 });

  let enviados = 0;
  for (const c of pendientes) {
    const r = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${clave}`, "Content-Type": "application/json" },
      // Un correo por persona: nadie ve las direcciones de las demás.
      body: JSON.stringify(para.map((a) => ({ from: remitente, to: [a], subject: c.asunto, text: c.cuerpo, html: `<p><b>${escapar(c.asunto)}</b></p><p>${escapar(c.cuerpo)}</p>` }))),
    }).then((x) => (x.ok ? "" : x.text().then((t) => t || `Resend respondió ${x.status}`)))
      .catch((e) => String(e));
    if (r) await sb.from("correos_pendientes").update({ error: r }).eq("id", c.id);
    else { await sb.from("correos_pendientes").update({ enviado_en: new Date().toISOString(), error: null }).eq("id", c.id); enviados++; }
  }
  return new Response(`Enviados: ${enviados}`, { status: 200 });
});
