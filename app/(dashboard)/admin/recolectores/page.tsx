"use client";

import {
  useState,
  useRef,
  useEffect,
  type FormEvent,
} from "react";

import {
  getSupabasePropietariaBrowser,
  cerrarSesionPropietaria,
} from "@/lib/supabase-propietaria-browser";



import PanelRecolectores, {
  type DatosPanelRecolectores,
  type RecolectorAdmin,
  type EstadoRecolector,
} from "./PanelRecolectores";

type Etapa = "login" | "autorizado";

function obtenerVencimiento(token: string): number {

  try {

    const partes = token.split(".");

    if (partes.length !== 3) return 0;

    const base64 = partes[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const payload = JSON.parse(
      atob(
        base64.padEnd(
          Math.ceil(base64.length / 4) * 4,
          "="
        )
      )
    );

    if (
      typeof payload.exp !== "number" ||
      !Number.isFinite(payload.exp)
    ) {
      return 0;
    }

    return payload.exp * 1000;

  } catch {
    return 0;
  }
}

export default function RecolectoresPage() {

  const [etapa, setEtapa] =
    useState<Etapa>("login");

  const [correo, setCorreo] = useState("");
  const [password, setPassword] = useState("");
  const [mostrarPassword, setMostrarPassword] =
    useState(false);





  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");



  const [datosPanel, setDatosPanel] =
    useState<DatosPanelRecolectores | null>(null);

  const tokenRef = useRef("");

  const cierrePorVencimiento = useRef(false);
  const ocupado = useRef(false);
  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;

    return () => {
      montado.current = false;
      tokenRef.current = "";

      if (!ocupado.current) {
        void cerrarSesionPropietaria()
          .catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {

    if (etapa !== "autorizado") return;

    const token = tokenRef.current;

    const vencimiento = obtenerVencimiento(token);

    function comprobarVencimiento() {

      if (
        !montado.current ||
        tokenRef.current !== token
      ) return;

      if (Date.now() < vencimiento) return;

      tokenRef.current = "";
      cierrePorVencimiento.current = true;

      setDatosPanel(null);



      setPassword("");
      setEtapa("login");

      setError(
        "Tu sesion administrativa vencio. " +
        "Verifica nuevamente tu identidad."
      );

    }

    const intervalo = window.setInterval(
      comprobarVencimiento,
      1000
    );

    window.addEventListener(
      "focus",
      comprobarVencimiento
    );

    document.addEventListener(
      "visibilitychange",
      comprobarVencimiento
    );

    return () => {

      window.clearInterval(intervalo);

      window.removeEventListener(
        "focus",
        comprobarVencimiento
      );

      document.removeEventListener(
        "visibilitychange",
        comprobarVencimiento
      );

    };

  }, [etapa, datosPanel]);

  useEffect(() => {

    if (
      etapa !== "login" ||
      cargando ||
      !cierrePorVencimiento.current
    ) return;

    cierrePorVencimiento.current = false;

    void cerrarSesionPropietaria()
      .catch(() => undefined);

  }, [etapa, cargando]);

  async function limpiarSesion() {

    setDatosPanel(null);

    tokenRef.current = "";

    setPassword("");
    setMostrarPassword(false);




    setEtapa("login");

    await cerrarSesionPropietaria();
  }

  async function salir() {

    if (ocupado.current) return;

    ocupado.current = true;
    setCargando(true);
    setError("");

    try {
      await limpiarSesion();
    } catch {
      setError(
        "No se pudo confirmar el cierre remoto."
      );
    } finally {
      if (!montado.current) {
        tokenRef.current = "";

        try {
          await cerrarSesionPropietaria();
        } catch {
          // No recuperar acceso desde una pantalla cerrada.
        }
      }

      ocupado.current = false;

      if (montado.current) {
        setCargando(false);
      }
    }
  }

  async function confirmarAcceso(token: string) {

    if (
      !montado.current ||
      cierrePorVencimiento.current ||
      obtenerVencimiento(token) <= Date.now()
    ) {
      throw new Error(
        "La sesion administrativa no esta vigente."
      );
    }

    const respuesta = await fetch(
      "/api/admin/recolectores",
      {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (!respuesta.ok) {
      throw new Error(
        "No se pudo confirmar el acceso administrativo."
      );
    }

    const datos = await respuesta.json();

    if (
      datos.success !== true ||
      typeof datos.propietarioId !== "string" ||
      !datos.propietarioId ||
      !Array.isArray(datos.recolectores) ||
      !Array.isArray(datos.historial)
    ) {
      throw new Error(
        "Respuesta administrativa no valida."
      );
    }

    if (!montado.current) {
      throw new Error("Pantalla cerrada.");
    }

    if (
      cierrePorVencimiento.current ||
      obtenerVencimiento(token) <= Date.now()
    ) {
      throw new Error(
        "La sesion administrativa vencio."
      );
    }

    tokenRef.current = token;

    setDatosPanel({
      propietarioId: datos.propietarioId,
      recolectores: datos.recolectores,
      historial: datos.historial,
    });




    setEtapa("autorizado");
  }

  async function verificarIdentidad(
    event: FormEvent<HTMLFormElement>
  ) {

    event.preventDefault();

    if (ocupado.current) return;

    ocupado.current = true;
    setCargando(true);
    setError("");

    try {

      const supabase =
        getSupabasePropietariaBrowser();

      const { data, error: errorLogin } =
        await supabase.auth.signInWithPassword({
          email: correo.trim(),
          password,
        });

      setPassword("");
      setMostrarPassword(false);

      if (errorLogin || !data.session) {
        throw new Error(
          "No se pudo verificar tu identidad."
        );
      }

      if (!montado.current) {
        throw new Error("Pantalla cerrada.");
      }

      if (!montado.current) {
        throw new Error("Pantalla cerrada.");
      }

      await confirmarAcceso(
        data.session.access_token
      );

    } catch (e) {

      try {
        await limpiarSesion();
      } catch {
        // No conservar acceso administrativo.
        tokenRef.current = "";
      }

      if (montado.current) {
        setError(
          e instanceof Error
            ? e.message
            : "No se pudo verificar la identidad."
        );
      }

    } finally {

      setPassword("");
      if (!montado.current) {
        tokenRef.current = "";

        try {
          await cerrarSesionPropietaria();
        } catch {
          // No recuperar acceso desde una pantalla cerrada.
        }
      }

      ocupado.current = false;

      if (montado.current) {
        setCargando(false);
      }

    }
  }





  async function ejecutarAccionPanel(
    cambio?: {
      recolector: RecolectorAdmin;
      nuevo: EstadoRecolector;
      motivo: string;
    }
  ) {

    if (
      ocupado.current ||
      !montado.current ||
      !tokenRef.current ||
      etapa !== "autorizado" ||
      !datosPanel
    ) return;

    if (
      cambio &&
      cambio.recolector.id === datosPanel.propietarioId
    ) return;

    ocupado.current = true;
    setCargando(true);
    setError("");

    const token = tokenRef.current;

    try {

      if (
        cierrePorVencimiento.current ||
        obtenerVencimiento(token) <= Date.now()
      ) {
        throw new Error(
          "La sesion administrativa vencio."
        );
      }

      let mensaje = "";

      if (cambio) {

        const respuesta = await fetch(
          "/api/admin/recolectores",
          {
            method: "PATCH",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              recolectorId: cambio.recolector.id,
              estadoEsperado:
                cambio.recolector.estado_aprobacion,
              estadoNuevo: cambio.nuevo,
              observaciones: cambio.motivo || null,
            }),
          }
        );

        if (
          respuesta.status === 401 ||
          respuesta.status === 403
        ) {
          throw new Error(
            "Acceso administrativo no autorizado."
          );
        }

        const resultado = await respuesta.json();

        if (!respuesta.ok || resultado.success !== true) {

          mensaje =
            typeof resultado.error === "string"
              ? resultado.error
              : "No se pudo confirmar el cambio.";

        }

      }

      if (
        !montado.current ||
        tokenRef.current !== token
      ) {
        throw new Error("Sesion finalizada.");
      }

      // Consultar nuevamente la fuente de verdad.
      // No modificar los registros de manera optimista.

      await confirmarAcceso(token);

      if (montado.current) {
        setError(mensaje);
      }

    } catch {

      try {
        await limpiarSesion();
      } catch {
        tokenRef.current = "";
      }

      if (montado.current) {

        setError(
          "No se pudo confirmar la operacion o la sesion. " +
          "Verifica tu identidad nuevamente y consulta " +
          "el estado actual antes de repetir un cambio."
        );

      }

    } finally {

      if (!montado.current) {

        tokenRef.current = "";

        try {
          await cerrarSesionPropietaria();
        } catch {
          // No recuperar acceso desde una pantalla cerrada.
        }

      }

      ocupado.current = false;

      if (montado.current) {
        setCargando(false);
      }

    }

  }

  if (etapa === "autorizado" && datosPanel) {

    return (

      <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-8">

        <header className="flex flex-wrap items-center justify-between gap-4">

          <div>

            <p className="text-sm font-semibold text-cyan-600">
              VIPACK / ADMINISTRACION
            </p>

            <h1 className="mt-2 text-3xl font-bold text-[#071b3f]">
              Recolectores
            </h1>

            <p className="mt-1 text-sm text-emerald-700">
              Identidad de propietaria verificada
            </p>

          </div>

          <button
            type="button"
            onClick={salir}
            disabled={cargando}
            className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            {cargando
              ? "Cerrando acceso..."
              : "Cerrar acceso personal"}
          </button>

        </header>

        {error && (

          <p
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>

        )}

        <PanelRecolectores
          propietarioId={datosPanel.propietarioId}
          recolectores={datosPanel.recolectores}
          historial={datosPanel.historial}
          ocupado={cargando}
          onActualizar={() => ejecutarAccionPanel()}
          onCambiarEstado={(recolector, nuevo, motivo) =>
            ejecutarAccionPanel({
              recolector,
              nuevo,
              motivo,
            })
          }
        />

      </main>

    );
  }

  const estiloInput =
    "w-full rounded-xl border border-slate-300 " +
    "px-4 py-3 text-slate-900 outline-none " +
    "focus:border-cyan-500";

  const estiloBoton =
    "w-full rounded-xl bg-[#071b3f] px-4 py-3 " +
    "font-semibold text-white hover:bg-cyan-800 " +
    "disabled:opacity-50";

  return (

    <main className="mx-auto max-w-6xl p-4 md:p-8">

      <header className="mb-8">

        <p className="text-sm font-semibold text-cyan-600">
          VIPACK / ADMINISTRACION
        </p>

        <h1 className="mt-2 text-3xl font-bold text-[#071b3f]">
          Recolectores
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Control de solicitudes y autorizaciones.
        </p>

      </header>

      <section className="mx-auto max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">

        <div className="bg-[#071b3f] p-6 text-center text-white">

          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="mx-auto mb-3 h-12 w-12 text-cyan-300"
            aria-hidden="true"
          >
            <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
            <path d="m9 12 2 2 4-4" />
          </svg>

          <h2 className="text-xl font-bold">
            Acceso de propietaria
          </h2>

          <p className="mt-2 text-sm text-slate-300">
            Seguridad administrativa VIPACK
          </p>

        </div>

        <div className="space-y-5 p-6">

          {etapa === "login" && (

            <form
              onSubmit={verificarIdentidad}
              className="space-y-5"
            >

              <div>

                <label
                  htmlFor="correo"
                  className="mb-2 block text-sm font-semibold"
                >
                  Correo electronico
                </label>

                <input
                  id="correo"
                  type="email"
                  autoComplete="username" name="correo-propietaria"
                  value={correo}
                  onChange={(e) =>
                    setCorreo(e.target.value)
                  }
                  required
                  disabled={cargando}
                  className={estiloInput}
                />

              </div>

              <div>

                <label
                  htmlFor="password"
                  className="mb-2 block text-sm font-semibold"
                >
                  Contraseña
                </label>

                <div className="flex rounded-xl border border-slate-300">

                  <input
                    id="password"
                    type={
                      mostrarPassword
                        ? "text"
                        : "password"
                    }
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) =>
                      setPassword(e.target.value)
                    }
                    required
                    disabled={cargando}
                    className="min-w-0 flex-1 rounded-xl px-4 py-3 outline-none"
                  />

                  <button
                    type="button"
                    disabled={cargando}
                    onClick={() =>
                      setMostrarPassword((v) => !v)
                    }
                    className="px-3 text-xs font-semibold text-cyan-700"
                  >
                    {mostrarPassword
                      ? "Ocultar"
                      : "Mostrar"}
                  </button>

                </div>

              </div>

              <button
                type="submit"
                disabled={cargando}
                className={estiloBoton}
              >
                {cargando
                  ? "Verificando..."
                  : "Verificar identidad"}
              </button>

            </form>

          )}









          {error && (

            <p
              role="alert"
              className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
            >
              {error}
            </p>

          )}

          {etapa !== "login" && (

            <button
              type="button"
              onClick={salir}
              disabled={cargando}
              className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50"
            >
              {etapa === "autorizado"
                ? "Cerrar acceso personal"
                : "Cancelar y salir"}
            </button>

          )}

          <p className="text-center text-xs text-slate-500">
            Acceso restringido a la propietaria.
          </p>

        </div>

      </section>

    </main>

  );
}