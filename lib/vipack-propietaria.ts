import "server-only";

import { getSupabaseAdmin } from "./supabase-admin";

export type AutorizacionPropietaria =
  | {
      autorizado: true;
      propietarioId: string;
    }
  | {
      autorizado: false;
      status: number;
      error: string;
    };

export async function autorizarPropietaria(
  authorization: string | null
): Promise<AutorizacionPropietaria> {

  const coincidencia =
    authorization?.match(/^Bearer ([^\s]+)$/i);

  if (!coincidencia) {
    return {
      autorizado: false,
      status: 401,
      error: "Verifica tu identidad personal.",
    };
  }

  const token = coincidencia[1];

  try {

    const supabase = getSupabaseAdmin();

    const {
      data: { user },
      error: errorUsuario,
    } = await supabase.auth.getUser(token);

    if (errorUsuario || !user || !user.email_confirmed_at) {
      return {
        autorizado: false,
        status: 401,
        error: "Sesion personal no valida.",
      };
    }

    const { data: identidad, error: errorIdentidad } =
      await supabase
        .from("vipack_propietarios")
        .select("id")
        .eq("id", user.id)
        .eq("activo", true)
        .maybeSingle();

    if (errorIdentidad) {
      return {
        autorizado: false,
        status: 503,
        error: "No se pudo verificar la autorizacion.",
      };
    }

    if (!identidad) {
      return {
        autorizado: false,
        status: 403,
        error: "Cuenta sin permisos de propietaria.",
      };
    }

    const { data: verificacion, error: errorToken } =
      await supabase.auth.getClaims(token);

    if (
      errorToken ||
      !verificacion?.claims ||
      verificacion.claims.sub !== user.id
    ) {
      return {
        autorizado: false,
        status: 401,
        error: "No se pudo verificar la sesion.",
      };
    }

    if (
      verificacion.claims.aal !== "aal1" &&
      verificacion.claims.aal !== "aal2"
    ) {
      return {
        autorizado: false,
        status: 403,
        error: "Nivel de autenticacion no valido.",
      };
    }

    return {
      autorizado: true,
      propietarioId: user.id,
    };

  } catch {

    return {
      autorizado: false,
      status: 503,
      error: "Servicio de autorizacion no disponible.",
    };

  }
}