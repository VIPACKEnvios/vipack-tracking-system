"use client";

import {
  createClient,
  type SupabaseClient,
} from "@supabase/supabase-js";

let cliente: SupabaseClient | null = null;

let cierreEnCurso: Promise<void> | null = null;

export function getSupabasePropietariaBrowser() {

  if (typeof window === "undefined") {
    throw new Error(
      "La autenticacion personal requiere navegador."
    );
  }

  if (cierreEnCurso) {
    throw new Error(
      "Espera a que termine el cierre de sesion."
    );
  }

  if (cliente) {
    return cliente;
  }

  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL;

  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Configuracion de autenticacion no disponible."
    );
  }

  cliente = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "vipack-propietaria-session",
    },
  });

  return cliente;
}

export function cerrarSesionPropietaria(): Promise<void> {

  if (cierreEnCurso) {
    return cierreEnCurso;
  }

  const actual = cliente;

  cliente = null;

  if (!actual) {
    return Promise.resolve();
  }

  cierreEnCurso = Promise.resolve()
    .then(async () => {

      const { error } =
        await actual.auth.signOut({
          scope: "local",
        });

      if (error) {
        throw error;
      }

    })
    .finally(() => {
      cierreEnCurso = null;
    });

  return cierreEnCurso;
}
