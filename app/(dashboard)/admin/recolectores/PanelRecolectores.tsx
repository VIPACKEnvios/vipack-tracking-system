"use client";

import { useMemo, useState } from "react";

export type EstadoRecolector =
  | "pendiente"
  | "aprobado"
  | "rechazado"
  | "suspendido";

export type RecolectorAdmin = {
  id: string;
  nombre: string;
  email: string;
  rol: string;
  activo: boolean;
  creado_en: string;
  estado_aprobacion: EstadoRecolector;
  aprobado_en: string | null;
  aprobado_por: string | null;
  observaciones_admin: string | null;
  actualizado_en: string;
};

export type MovimientoRecolector = {
  id: string;
  recolector_id: string;
  propietario_id: string;
  estado_anterior: EstadoRecolector;
  estado_nuevo: EstadoRecolector;
  observaciones: string | null;
  creado_en: string;
};

export type DatosPanelRecolectores = {
  propietarioId: string;
  recolectores: RecolectorAdmin[];
  historial: MovimientoRecolector[];
};

type Props = DatosPanelRecolectores & {
  ocupado: boolean;
  onActualizar: () => Promise<void>;
  onCambiarEstado: (
    recolector: RecolectorAdmin,
    nuevo: EstadoRecolector,
    motivo: string
  ) => Promise<void>;
};

const ESTADOS = [
  "pendiente",
  "aprobado",
  "suspendido",
  "rechazado",
] as const;

const etiquetas: Record<EstadoRecolector, string> = {
  pendiente: "Pendiente",
  aprobado: "Aprobado",
  suspendido: "Suspendido",
  rechazado: "Rechazado",
};

const colores: Record<EstadoRecolector, string> = {
  pendiente: "bg-amber-50 text-amber-800",
  aprobado: "bg-emerald-50 text-emerald-800",
  suspendido: "bg-slate-100 text-slate-700",
  rechazado: "bg-red-50 text-red-800",
};

function fecha(valor: string | null) {
  if (!valor) return "Sin registro";

  const resultado = new Date(valor);

  if (Number.isNaN(resultado.getTime())) {
    return "Fecha no disponible";
  }

  return resultado.toLocaleString("es-MX", {
    timeZone: "America/Tijuana",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function PanelRecolectores({
  propietarioId,
  recolectores,
  historial,
  ocupado,
  onActualizar,
  onCambiarEstado,
}: Props) {

  const [filtro, setFiltro] =
    useState<EstadoRecolector | "todos">("todos");

  const [busqueda, setBusqueda] = useState("");

  const [vista, setVista] =
    useState<"recolectores" | "historial">(
      "recolectores"
    );

  const [seleccion, setSeleccion] = useState<{
    recolector: RecolectorAdmin;
    nuevo: EstadoRecolector;
  } | null>(null);

  const [motivo, setMotivo] = useState("");

  const requiereMotivo =
    seleccion?.nuevo === "rechazado" ||
    seleccion?.nuevo === "suspendido";

  function iniciarCambio(
    recolector: RecolectorAdmin,
    nuevo: EstadoRecolector
  ) {
    if (ocupado || recolector.id === propietarioId) return;

    setMotivo("");
    setSeleccion({ recolector, nuevo });
  }

  async function confirmarCambio() {
    if (!seleccion || ocupado) return;
    if (requiereMotivo && !motivo.trim()) return;

    const actual = seleccion;

    setSeleccion(null);

    await onCambiarEstado(
      actual.recolector,
      actual.nuevo,
      motivo.trim()
    );

    setMotivo("");
  }

  const contadores = useMemo(() => {

    const resultado: Record<EstadoRecolector, number> = {
      pendiente: 0,
      aprobado: 0,
      suspendido: 0,
      rechazado: 0,
    };

    for (const recolector of recolectores) {
      if (ESTADOS.includes(recolector.estado_aprobacion)) {
        resultado[recolector.estado_aprobacion]++;
      }
    }

    return resultado;

  }, [recolectores]);

  const filtrados = useMemo(() => {

    const termino = busqueda.trim().toLowerCase();

    return recolectores.filter((recolector) => {

      const coincideEstado =
        filtro === "todos" ||
        recolector.estado_aprobacion === filtro;

      const coincideBusqueda =
        !termino ||
        `${recolector.nombre} ${recolector.email}`
          .toLowerCase()
          .includes(termino);

      return coincideEstado && coincideBusqueda;
    });

  }, [recolectores, filtro, busqueda]);

  const nombres = useMemo(
    () => new Map(
      recolectores.map((r) => [r.id, r.nombre])
    ),
    [recolectores]
  );

  return (

    <section className="space-y-6">

      <div className="rounded-2xl bg-[#071b3f] p-6 text-white">

        <p className="text-xs font-bold tracking-widest text-cyan-300">
          VIPACK / SEGURIDAD
        </p>

        <h2 className="mt-2 text-2xl font-bold">
          Administracion de recolectores
        </h2>

        <p className="mt-2 text-sm text-slate-300">
          Control de accesos y solicitudes de registro.
        </p>

      </div>

      <div className="flex justify-end">

        <button
          type="button"
          disabled={ocupado || !!seleccion}
          onClick={() => void onActualizar()}
          className="rounded-xl border bg-white px-4 py-3 text-sm font-semibold text-[#071b3f] disabled:opacity-50"
        >
          {ocupado ? "Procesando..." : "Actualizar registros"}
        </button>

      </div>

      {seleccion && (

        <div
          role="region"
          aria-label="Confirmar cambio administrativo"
          className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50 p-5"
        >

          <h3 className="font-bold text-[#071b3f]">
            Confirmar cambio de acceso
          </h3>

          <p className="text-sm">
            {seleccion.recolector.nombre}
          </p>

          <p className="text-sm">
            {etiquetas[seleccion.recolector.estado_aprobacion]}
            {" → "}
            {etiquetas[seleccion.nuevo]}
          </p>

          <label
            htmlFor="motivo-administrativo"
            className="block text-sm font-semibold"
          >
            {requiereMotivo
              ? "Motivo obligatorio"
              : "Observaciones opcionales"}
          </label>

          <textarea
            id="motivo-administrativo"
            rows={3}
            maxLength={1000}
            disabled={ocupado}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            className="w-full rounded-xl border bg-white p-3"
          />

          <div className="flex flex-wrap gap-3">

            <button
              type="button"
              disabled={
                ocupado ||
                (requiereMotivo && !motivo.trim())
              }
              onClick={() => void confirmarCambio()}
              className="rounded-xl bg-[#071b3f] px-5 py-3 font-semibold text-white disabled:opacity-50"
            >
              Confirmar cambio
            </button>

            <button
              type="button"
              disabled={ocupado}
              onClick={() => {
                setSeleccion(null);
                setMotivo("");
              }}
              className="rounded-xl border bg-white px-5 py-3"
            >
              Cancelar
            </button>

          </div>

        </div>

      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">

        {ESTADOS.map((estado) => (

          <button
            key={estado}
            type="button"
            aria-pressed={filtro === estado}
            onClick={() => {
              setFiltro(estado);
              setVista("recolectores");
            }}
            className={
              "rounded-2xl border bg-white p-4 text-left " +
              (filtro === estado
                ? "border-cyan-500 ring-1 ring-cyan-500"
                : "border-slate-200")
            }
          >

            <span className="text-sm text-slate-500">
              {etiquetas[estado]}s
            </span>

            <span className="mt-2 block text-3xl font-bold text-[#071b3f]">
              {contadores[estado]}
            </span>

          </button>

        ))}

      </div>

      <div className="flex flex-wrap gap-2">

        {(["recolectores", "historial"] as const).map(
          (opcion) => (

            <button
              key={opcion}
              type="button"
              aria-pressed={vista === opcion}
              onClick={() => setVista(opcion)}
              className={
                "rounded-xl px-4 py-3 text-sm font-semibold " +
                (vista === opcion
                  ? "bg-[#071b3f] text-white"
                  : "border bg-white text-slate-600")
              }
            >
              {opcion === "recolectores"
                ? "Recolectores"
                : "Historial"}
            </button>

          )
        )}

      </div>

      {vista === "recolectores" && (

        <div className="space-y-4">

          <div className="grid gap-3 md:grid-cols-2">

            <input
              type="search"
              aria-label="Buscar recolector"
              placeholder="Buscar por nombre o correo"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-3"
            />

            <select
              aria-label="Filtrar por estado"
              value={filtro}
              onChange={(e) =>
                setFiltro(
                  e.target.value as EstadoRecolector | "todos"
                )
              }
              className="rounded-xl border border-slate-200 bg-white px-4 py-3"
            >

              <option value="todos">Todos los estados</option>

              {ESTADOS.map((estado) => (
                <option key={estado} value={estado}>
                  {etiquetas[estado]}
                </option>
              ))}

            </select>

          </div>

          <p className="text-sm text-slate-500">
            {filtrados.length} de {recolectores.length} registros cargados
          </p>

          {filtrados.length === 0 && (

            <div className="rounded-2xl border bg-white p-8 text-center text-slate-500">
              No hay recolectores en esta categoria.
            </div>

          )}

          {filtrados.map((recolector) => {

            const protegida =
              recolector.id === propietarioId;

            return (

              <article
                key={recolector.id}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
              >

                <div className="flex flex-wrap items-start justify-between gap-3">

                  <div className="min-w-0">

                    <h3 className="break-words font-bold text-[#071b3f]">
                      {recolector.nombre}
                    </h3>

                    <p className="break-all text-sm text-slate-500">
                      {recolector.email}
                    </p>

                  </div>

                  <span className={
                    "rounded-full px-3 py-1 text-xs font-semibold " +
                    colores[recolector.estado_aprobacion]
                  }>
                    {etiquetas[recolector.estado_aprobacion]}
                  </span>

                </div>

                <div className="grid gap-2 text-sm text-slate-600 md:grid-cols-2">

                  <p>
                    Registro: {fecha(recolector.creado_en)}
                  </p>

                  <p>
                    Acceso: {recolector.activo
                      ? "Habilitado"
                      : "Deshabilitado"}
                  </p>

                  <p>
                    Actualizado: {fecha(recolector.actualizado_en)}
                  </p>

                </div>

                {recolector.observaciones_admin && (

                  <p className="break-words rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
                    {recolector.observaciones_admin}
                  </p>

                )}

                {!protegida && (

                  <div className="flex flex-wrap gap-2 border-t pt-3">

                    {recolector.estado_aprobacion !== "aprobado" && (

                      <button
                        type="button"
                        disabled={ocupado || !!seleccion}
                        onClick={() =>
                          iniciarCambio(recolector, "aprobado")
                        }
                        className="rounded-xl bg-[#071b3f] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {recolector.estado_aprobacion === "suspendido"
                          ? "Reactivar"
                          : "Aprobar"}
                      </button>

                    )}

                    {recolector.estado_aprobacion === "pendiente" && (

                      <button
                        type="button"
                        disabled={ocupado || !!seleccion}
                        onClick={() =>
                          iniciarCambio(recolector, "rechazado")
                        }
                        className="rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-50"
                      >
                        Rechazar
                      </button>

                    )}

                    {recolector.estado_aprobacion === "aprobado" && (

                      <button
                        type="button"
                        disabled={ocupado || !!seleccion}
                        onClick={() =>
                          iniciarCambio(recolector, "suspendido")
                        }
                        className="rounded-xl border border-amber-300 px-4 py-2 text-sm font-semibold text-amber-800 disabled:opacity-50"
                      >
                        Suspender
                      </button>

                    )}

                  </div>

                )}

                {protegida && (

                  <p className="rounded-xl bg-cyan-50 p-3 text-sm font-semibold text-cyan-800">
                    Cuenta propietaria protegida.
                  </p>

                )}

              </article>

            );
          })}

        </div>

      )}

      {vista === "historial" && (

        <div className="space-y-3">

          <h3 className="font-bold text-[#071b3f]">
            Historial administrativo
          </h3>

          <p className="text-sm text-slate-500">
            Ultimos movimientos disponibles, hasta 100 registros.
          </p>

          {historial.length === 0 && (

            <div className="rounded-2xl border bg-white p-8 text-center text-slate-500">
              No existen movimientos registrados.
            </div>

          )}

          {historial.map((movimiento) => (

            <article
              key={movimiento.id}
              className="space-y-2 rounded-2xl border bg-white p-4"
            >

              <p className="font-semibold text-[#071b3f]">
                {nombres.get(movimiento.recolector_id) ||
                  movimiento.recolector_id}
              </p>

              <p className="text-sm text-slate-600">
                {etiquetas[movimiento.estado_anterior]}
                {" → "}
                {etiquetas[movimiento.estado_nuevo]}
              </p>

              <p className="text-xs text-slate-500">
                {fecha(movimiento.creado_en)}
              </p>

              {movimiento.observaciones && (

                <p className="break-words text-sm text-slate-600">
                  {movimiento.observaciones}
                </p>

              )}

            </article>

          ))}

        </div>

      )}

      <p className="text-xs text-slate-500">
        Horarios de Tijuana. Control administrativo de accesos.
      </p>

    </section>

  );
}
