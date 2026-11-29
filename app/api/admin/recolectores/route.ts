import { NextRequest, NextResponse } from "next/server";
import { verificarSesionAdmin } from "@/lib/vipack-auth";
import { autorizarPropietaria } from "@/lib/vipack-propietaria";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const ESTADOS = new Set([
  "pendiente",
  "aprobado",
  "rechazado",
  "suspendido",
]);

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

async function autorizar(request: NextRequest) {
  if (!(await verificarSesionAdmin(request))) {
    return {
      autorizado: false as const,
      status: 401,
      error: "Sesion administrativa requerida.",
    };
  }

  return autorizarPropietaria(
    request.headers.get("authorization")
  );
}

export async function GET(request: NextRequest) {
  try {
    const acceso = await autorizar(request);

    if (!acceso.autorizado) {
      return responder(
        { success: false, error: acceso.error },
        acceso.status
      );
    }

    const supabase = getSupabaseAdmin();

    const [recolectores, historial] =
      await Promise.all([
        supabase
          .from("recolectores")
          .select(
            "id,nombre,email,rol,activo,creado_en," +
            "estado_aprobacion,aprobado_en," +
            "aprobado_por,observaciones_admin,actualizado_en"
          )
          .eq("rol", "recolector")
          .order("creado_en", { ascending: false })
          .limit(1000),

        supabase
          .from("recolectores_historial_aprobacion")
          .select(
            "id,recolector_id,propietario_id," +
            "estado_anterior,estado_nuevo," +
            "observaciones,creado_en"
          )
          .order("creado_en", { ascending: false })
          .limit(100),
      ]);

    if (recolectores.error || historial.error) {
      return responder(
        {
          success: false,
          error: "No se pudo consultar la administracion.",
        },
        503
      );
    }

    return responder({
      success: true,
      propietarioId: acceso.propietarioId,
      recolectores: recolectores.data ?? [],
      historial: historial.data ?? [],
    });
  } catch {
    return responder(
      { success: false, error: "Error de administracion." },
      500
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const acceso = await autorizar(request);

    if (!acceso.autorizado) {
      return responder(
        { success: false, error: acceso.error },
        acceso.status
      );
    }

    const origen = request.headers.get("origin");

    if (origen !== request.nextUrl.origin) {
      return responder(
        { success: false, error: "Origen no autorizado." },
        403
      );
    }

    const contentType =
      request.headers.get("content-type") ?? "";

    if (
      contentType.split(";")[0].trim().toLowerCase()
        !== "application/json"
    ) {
      return responder(
        { success: false, error: "Formato no permitido." },
        415
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return responder(
        { success: false, error: "JSON no valido." },
        400
      );
    }

    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body)
    ) {
      return responder(
        { success: false, error: "Datos no validos." },
        400
      );
    }

    const datos = body as Record<string, unknown>;

    const camposPermitidos = new Set([
      "recolectorId",
      "estadoEsperado",
      "estadoNuevo",
      "observaciones",
    ]);

    if (
      Object.keys(datos).some(
        (campo) => !camposPermitidos.has(campo)
      )
    ) {
      return responder(
        { success: false, error: "Campos no permitidos." },
        400
      );
    }

    const recolectorId =
      typeof datos.recolectorId === "string"
        ? datos.recolectorId.trim()
        : "";

    const estadoEsperado =
      typeof datos.estadoEsperado === "string"
        ? datos.estadoEsperado
        : "";

    const estadoNuevo =
      typeof datos.estadoNuevo === "string"
        ? datos.estadoNuevo
        : "";

    if (
      datos.observaciones !== undefined &&
      datos.observaciones !== null &&
      typeof datos.observaciones !== "string"
    ) {
      return responder(
        { success: false, error: "Motivo no valido." },
        400
      );
    }

    const observaciones =
      typeof datos.observaciones === "string"
        ? datos.observaciones.trim()
        : "";

    if (
      !UUID.test(recolectorId) ||
      !ESTADOS.has(estadoEsperado) ||
      !ESTADOS.has(estadoNuevo) ||
      estadoEsperado === estadoNuevo ||
      observaciones.length > 1000
    ) {
      return responder(
        { success: false, error: "Solicitud no valida." },
        400
      );
    }

    if (
      recolectorId.toLowerCase() ===
      acceso.propietarioId.toLowerCase()
    ) {
      return responder(
        {
          success: false,
          error: "La cuenta propietaria esta protegida.",
        },
        403
      );
    }

    if (
      ["rechazado", "suspendido"].includes(estadoNuevo) &&
      !observaciones
    ) {
      return responder(
        { success: false, error: "Debes indicar el motivo." },
        400
      );
    }

    const supabase = getSupabaseAdmin();

    // Confirmacion administrativa exclusiva de recolectores.
    if (estadoNuevo === "aprobado") {
      if (
        !["pendiente", "rechazado", "suspendido"]
          .includes(estadoEsperado)
      ) {
        return responder(
          {
            success: false,
            error: "Transicion de estado no permitida",
          },
          400
        );
      }

      const [perfil, propietarioProtegido] =
        await Promise.all([
          supabase
            .from("recolectores")
            .select("id,email,rol,activo,estado_aprobacion")
            .eq("id", recolectorId)
            .maybeSingle(),

          supabase
            .from("vipack_propietarios")
            .select("id")
            .eq("id", recolectorId)
            .maybeSingle(),
        ]);

      if (perfil.error || propietarioProtegido.error) {
        return responder(
          {
            success: false,
            error: "No se pudo verificar al recolector.",
          },
          503
        );
      }

      if (propietarioProtegido.data) {
        return responder(
          {
            success: false,
            error: "La cuenta propietaria esta protegida.",
          },
          403
        );
      }

      if (
        !perfil.data ||
        perfil.data.rol !== "recolector"
      ) {
        return responder(
          {
            success: false,
            error: "Recolector no encontrado.",
          },
          404
        );
      }

      if (
        perfil.data.estado_aprobacion !== estadoEsperado ||
        perfil.data.activo !== false
      ) {
        return responder(
          {
            success: false,
            error: "El estado cambio. Actualiza la lista.",
          },
          409
        );
      }

      const {
        data: cuenta,
        error: errorCuenta,
      } = await supabase.auth.admin.getUserById(recolectorId);

      const correoPerfil =
        typeof perfil.data.email === "string"
          ? perfil.data.email.trim().toLowerCase()
          : "";

      if (
        errorCuenta ||
        !cuenta.user ||
        cuenta.user.id.toLowerCase() !==
          recolectorId.toLowerCase() ||
        !correoPerfil ||
        cuenta.user.email?.trim().toLowerCase() !== correoPerfil ||
        cuenta.user.app_metadata?.tipo_cuenta === "propietario"
      ) {
        return responder(
          {
            success: false,
            error: "No se pudo verificar la identidad del recolector.",
          },
          503
        );
      }

      if (!cuenta.user.email_confirmed_at) {
        const {
          data: confirmacion,
          error: errorConfirmacion,
        } = await supabase.auth.admin.updateUserById(
          recolectorId,
          { email_confirm: true }
        );

        if (
          errorConfirmacion ||
          !confirmacion.user ||
          confirmacion.user.id.toLowerCase() !==
            recolectorId.toLowerCase() ||
          !confirmacion.user.email_confirmed_at ||
          confirmacion.user.email?.trim().toLowerCase() !==
            correoPerfil
        ) {
          return responder(
            {
              success: false,
              error: "No se pudo confirmar el correo. Aprobacion cancelada.",
            },
            503
          );
        }
      }
    }

    const { data, error } = await supabase.rpc(
      "vipack_cambiar_estado_recolector",
      {
        p_propietario_id: acceso.propietarioId,
        p_recolector_id: recolectorId,
        p_estado_esperado: estadoEsperado,
        p_estado_nuevo: estadoNuevo,
        p_observaciones: observaciones || null,
      }
    );

    if (error) {
      if (error.code === "42501") {
        return responder(
          { success: false, error: "Operacion no autorizada." },
          403
        );
      }

      if (error.code === "40001") {
        return responder(
          {
            success: false,
            error: "El estado cambio. Actualiza la lista.",
          },
          409
        );
      }

      if (
        error.code === "P0001" &&
        [
          "Transicion de estado no permitida",
          "Debe indicar el motivo",
        ].includes(error.message)
      ) {
        return responder(
          { success: false, error: error.message },
          400
        );
      }

      return responder(
        {
          success: false,
          error: "No se pudo confirmar el cambio. Actualiza la lista.",
        },
        503
      );
    }

    if (!data || data.success !== true) {
      return responder(
        {
          success: false,
          error: "Respuesta no confirmada. Actualiza la lista.",
        },
        502
      );
    }

    return responder({
      success: true,
      resultado: data,
    });
  } catch {
    return responder(
      {
        success: false,
        error: "No se pudo confirmar la operacion.",
      },
      500
    );
  }
}