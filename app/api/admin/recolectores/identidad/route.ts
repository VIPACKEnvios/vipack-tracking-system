import { NextRequest, NextResponse } from "next/server";

import { verificarSesionAdmin } from "@/lib/vipack-auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function responder(
  datos: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(datos, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}

export async function GET(request: NextRequest) {

  try {

    if (!(await verificarSesionAdmin(request))) {
      return responder(
        {
          success: false,
          error: "Sesion administrativa requerida.",
        },
        401
      );
    }

    const authorization =
      request.headers.get("authorization");

    const coincidencia =
      authorization?.match(/^Bearer ([^\s]+)$/i);

    if (!coincidencia) {
      return responder(
        {
          success: false,
          error: "Sesion personal requerida.",
        },
        401
      );
    }

    const token = coincidencia[1];

    const supabase = getSupabaseAdmin();

    const {
      data: { user },
      error: errorUsuario,
    } = await supabase.auth.getUser(token);

    if (
      errorUsuario ||
      !user ||
      !user.email_confirmed_at
    ) {
      return responder(
        {
          success: false,
          error: "Identidad no verificada.",
        },
        401
      );
    }

    const { data: identidad, error: errorIdentidad } =
      await supabase
        .from("vipack_propietarios")
        .select("id")
        .eq("id", user.id)
        .eq("activo", true)
        .maybeSingle();

    if (errorIdentidad) {
      return responder(
        {
          success: false,
          error: "Servicio de autorizacion no disponible.",
        },
        503
      );
    }

    if (!identidad) {
      return responder(
        {
          success: false,
          error: "Cuenta sin permisos de propietaria.",
        },
        403
      );
    }

    const { data: verificacion, error: errorToken } =
      await supabase.auth.getClaims(token);

    if (
      errorToken ||
      !verificacion?.claims ||
      verificacion.claims.sub !== user.id
    ) {
      return responder(
        {
          success: false,
          error: "Sesion personal no valida.",
        },
        401
      );
    }

    const nivel = verificacion.claims.aal;

    if (nivel !== "aal1" && nivel !== "aal2") {
      return responder(
        {
          success: false,
          error: "Nivel de autenticacion no valido.",
        },
        403
      );
    }

    return responder({
      success: true,
      identidadVerificada: true,
      requiereMfa: false,
    });

  } catch {

    return responder(
      {
        success: false,
        error: "No se pudo verificar la identidad.",
      },
      503
    );

  }
}