import { createBrowserClient } from "@supabase/ssr";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
export const CONFIGURADO = Boolean(SUPABASE_URL && SUPABASE_KEY);

export const clienteSupabase = () => createBrowserClient(SUPABASE_URL, SUPABASE_KEY);
