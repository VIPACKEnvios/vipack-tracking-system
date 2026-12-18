"use client";

import { useEffect, useRef, useState } from "react";
import { autorizarGuiaImagen, type ResultadoAutorizacionGuia } from "./autorizarGuiaImagen";
import {
  consultarAutorizacionPersistente,
  recuperarImagenAutorizada,
  coincidenDatosRegistrados,
  type EntradaConsultaPersistente,
  type ResultadoConsultaPersistente,
} from "./recuperarAutorizacionGuia";
import type { ResultadoOCR } from "./ocrGuias";
import {
  buscarClienteGuia,
  firmaIdentificacion,
  identidadFirmadaVigente,
  type RespuestaIdentificacion,
  type CandidatoERP,
} from "./buscarClienteGuia";
import {
  extraerDatosGuia,
  type DatosGuia,
  type PaqueteriaGuia,
} from "./extraerDatosGuias";

type Servicio = "" | "ocurre" | "domicilio";

type GuiaImagen = {
  id: string;
  archivo: File;
  vista: string;
  huella: string;
  servicio: Servicio;
  ocr?: ResultadoOCR;
  errorOCR?: string;
  datos?: DatosGuia;
  textoOriginalOCR?: string;
  revisada?: boolean;
  identificacion?: RespuestaIdentificacion;
  firmaCliente?: string;
  errorCliente?: string;
  clienteConfirmado?: {
    idCliente: number;
    nombre: string;
    telefonoParcial: string;
    firma: string;
    confirmadoEn: string;
    identidadFirmada: string | null;
    identidadExpiraEn: string | null;
  };
};

export default function GuiasPorImagen() {
  const [guias, setGuias] = useState<GuiaImagen[]>([]);
  const [autorizaciones, setAutorizaciones] = useState<Record<string, ResultadoAutorizacionGuia>>({});
  const bloqueosAutorizacion = useRef(new Set<string>());
  const [bloqueosVisuales, setBloqueosVisuales] =
    useState<Record<string, boolean>>({});
  const [consultasPersistentes, setConsultasPersistentes] =
    useState<Record<string, ResultadoConsultaPersistente>>({});
  const [imagenesVerificadas, setImagenesVerificadas] =
    useState<Record<string, string>>({});
  const [alertasPersistentes, setAlertasPersistentes] =
    useState<Record<string, boolean>>({});
  const [mensaje, setMensaje] = useState("");
  const [notificacionActiva, setNotificacionActiva] =
    useState<number | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [vistaActiva, setVistaActiva] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [relojIdentidad, setRelojIdentidad] = useState(0);

  useEffect(() => {
    const actualizar = () => setRelojIdentidad(Date.now());

    actualizar();

    const intervalo = window.setInterval(actualizar, 1000);

    return () => window.clearInterval(intervalo);
  }, []);

  const [progresoOCR, setProgresoOCR] = useState("");
  const [progresoClientes, setProgresoClientes] = useState("");
  const consultaClientesRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      consultaClientesRef.current?.abort();
    };
  }, []);
  const inputRef = useRef<HTMLInputElement>(null);
  const urlsRef = useRef(new Set<string>());
  const huellasRef = useRef(new Set<string>());
  const procesandoRef = useRef(false);
  const extraccionAutomaticaRef = useRef(new Set<string>());
  const confirmacionManualRef = useRef(new Set<string>());
  const identificacionAutomaticaRef = useRef(new Set<string>());

  useEffect(() => {
    const urls = urlsRef.current;

    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const agregarImagenes = async (archivos: File[]) => {
    if (procesandoRef.current) return;

    procesandoRef.current = true;
    setOcupado(true);

    const nuevas: GuiaImagen[] = [];
    let duplicadas = 0;
    let rechazadas = 0;

    try {
      for (const archivo of archivos) {
        if (
          !["image/jpeg", "image/png", "image/webp"].includes(archivo.type) ||
          archivo.size === 0 ||
          archivo.size > 10 * 1024 * 1024
        ) {
          rechazadas++;
          continue;
        }

        if (huellasRef.current.size >= 100) {
          rechazadas++;
          continue;
        }

        const hash = await crypto.subtle.digest(
          "SHA-256",
          await archivo.arrayBuffer()
        );

        const huella = Array.from(new Uint8Array(hash))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");

        if (huellasRef.current.has(huella)) {
          duplicadas++;
          continue;
        }

        const vista = URL.createObjectURL(archivo);

        urlsRef.current.add(vista);
        huellasRef.current.add(huella);

        nuevas.push({
          id: crypto.randomUUID(),
          archivo,
          vista,
          huella,
          servicio: "",
        });
      }
    } catch {
      setMensaje("Error al preparar una imagen. Revisa los archivos.");
    } finally {
      setGuias((prev) => [...prev, ...nuevas]);

      setMensaje(
        `${nuevas.length} agregadas | ${duplicadas} duplicadas | ${rechazadas} rechazadas`
      );

      procesandoRef.current = false;
      setOcupado(false);
    }
  };

  const eliminar = (id: string) => {
    if (procesandoRef.current || bloqueosAutorizacion.current.has(id)) return;
    const guia = guias.find((item) => item.id === id);

    if (!guia) return;

    URL.revokeObjectURL(guia.vista);
    urlsRef.current.delete(guia.vista);
    huellasRef.current.delete(guia.huella);

    if (vistaActiva === guia.vista) {
      setVistaActiva(null);
    }

    setGuias((prev) => prev.filter((item) => item.id !== id));
  };

  const limpiar = () => {
    if (procesandoRef.current || bloqueosAutorizacion.current.size) return;
    setAutorizaciones({});
    urlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    urlsRef.current.clear();
    huellasRef.current.clear();

    setGuias([]);
    setVistaActiva(null);
    setMensaje("");
  };

  const cambiarServicio = (id: string, servicio: Servicio) => {
    if (procesandoRef.current || bloqueosAutorizacion.current.has(id)) return;
    setGuias((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              servicio,
              revisada: false,
              datos: item.datos
                ? { ...item.datos, servicio }
                : undefined,
            }
          : item
      )
    );
  };

  const asignarServicio = (servicio: Servicio) => {
    if (procesandoRef.current || bloqueosAutorizacion.current.size) return;
    setGuias((prev) =>
      prev.map((item) => ({
        ...item,
        servicio,
        revisada: false,
        datos: item.datos
          ? { ...item.datos, servicio }
          : undefined,
      }))
    );
  };

  const extraerDatos = async () => {
    if (procesandoRef.current || guias.length === 0) return;

    procesandoRef.current = true;
    setOcupado(true);
    setMensaje("");

    const lote = guias.filter((guia) => !guia.ocr);
    let posicion = 0;
    let correctas = 0;
    let errores = 0;

    let motor: Awaited<
      ReturnType<typeof import("./ocrGuias").crearMotorOCR>
    > | undefined;

    try {
      if (lote.length === 0) {
        setMensaje("Todas las fotografias ya fueron procesadas.");
        return;
      }

      const { crearMotorOCR, detectarPaqueteria } =
        await import("./ocrGuias");

      setProgresoOCR("Preparando motor OCR local...");

      motor = await crearMotorOCR((porcentaje, estado) => {
        setProgresoOCR(
          `Fotografia ${posicion + 1}/${lote.length} | ${estado} | ${porcentaje}%`
        );
      });

      for (const guia of lote) {
        try {
          const resultado = await motor.recognize(guia.archivo);

          const texto = resultado.data.text.trim();

          if (!texto) {
            throw new Error("No se encontro texto legible.");
          }

          const ocr: ResultadoOCR = {
            texto,
            confianza: Math.round(resultado.data.confidence),
            paqueteria: detectarPaqueteria(texto),
          };

          setGuias((prev) =>
            prev.map((item) =>
              item.id === guia.id
                ? {
                    ...item,
                    ocr,
                    textoOriginalOCR: texto,
                    datos: {
                      ...extraerDatosGuia(
                        texto,
                        ocr.paqueteria
                      ),
                      servicio: item.servicio,
                    },
                    revisada: false,
                    errorOCR: undefined,
                  }
                : item
            )
          );

          correctas++;
        } catch {
          errores++;

          setGuias((prev) =>
            prev.map((item) =>
              item.id === guia.id
                ? {
                    ...item,
                    errorOCR: "No se pudo leer la fotografia. Puedes reintentar.",
                  }
                : item
            )
          );
        }

        posicion++;
      }

      setMensaje(
        `${correctas} fotografias procesadas | ${errores} con errores`
      );
    } catch {
      setMensaje(
        "No se pudo iniciar el motor OCR local. Revisar los recursos."
      );
    } finally {
      try {
        await motor?.terminate();
      } finally {
        procesandoRef.current = false;
        setOcupado(false);
        setProgresoOCR("");
      }
    }
  };

  const pendientes = guias.filter((item) => !item.servicio).length;

  const actualizarDatos = (
    id: string,
    cambios: Partial<DatosGuia>
  ) => {
    setGuias((prev) =>
      prev.map((item) =>
        item.id === id && item.datos
          ? {
              ...item,
              datos: { ...item.datos, ...cambios },
              revisada: false,
              identificacion: undefined,
              firmaCliente: undefined,
              clienteConfirmado: undefined,
              errorCliente: undefined,
            }
          : item
      )
    );
  };

  const reprocesarTexto = (id: string) => {
    setGuias((prev) =>
      prev.map((item) => {
        if (item.id !== id || !item.ocr) return item;

        return {
          ...item,
          datos: {
            ...extraerDatosGuia(
              item.ocr.texto,
              item.datos?.paqueteria ?? item.ocr.paqueteria
            ),
            servicio: item.servicio,
          },
          revisada: false,
          identificacion: undefined,
          firmaCliente: undefined,
          clienteConfirmado: undefined,
          errorCliente: undefined,
        };
      })
    );
  };

  const esDuplicada = (
    guia: GuiaImagen,
    lote: GuiaImagen[]
  ): boolean => {
    const rastreo = guia.datos?.rastreo.trim();

    if (!rastreo || !guia.datos?.paqueteria) {
      return false;
    }

    return lote.some(
      (otra) =>
        otra.id !== guia.id &&
        otra.datos?.paqueteria === guia.datos?.paqueteria &&
        otra.datos?.rastreo.trim() === rastreo
    );
  };


  const obtenerBloqueos = (
    guia: GuiaImagen,
    lote: GuiaImagen[]
  ): string[] => {
    const datos = guia.datos;

    if (!datos) return ["Datos pendientes de extraccion."];

    const bloqueos: string[] = [];

    if (!datos.paqueteria) {
      bloqueos.push("Seleccionar paqueteria.");
    }

    const formato =
      datos.paqueteria === "Paquetexpress"
        ? /^\d{12}$/
        : /^\d{11}$/;

    if (!formato.test(datos.rastreo.trim())) {
      bloqueos.push("Revisar numero de rastreo.");
    }

    if (!datos.destinatario.trim()) {
      bloqueos.push("Confirmar destinatario.");
    }

    if (!datos.ciudad.trim() || !datos.estado.trim()) {
      bloqueos.push("Completar ciudad y estado.");
    }





    if (
      datos.cantidadCajas === null ||
      !Number.isSafeInteger(datos.cantidadCajas) ||
      datos.cantidadCajas <= 0
    ) {
      bloqueos.push("Confirmar cantidad de cajas o bultos.");
    }

    if (!guia.servicio) {
      bloqueos.push("Seleccionar tipo de servicio.");
    }



    if (
      datos.telefono.trim() &&
      !/^\d{10}$/.test(datos.telefono.trim())
    ) {
      bloqueos.push("Revisar telefono de la guia.");
    }

    if (esDuplicada(guia, lote)) {
      bloqueos.push("Numero de rastreo duplicado en el lote.");
    }

    return bloqueos;
  };

  const confirmarRevision = (
    id: string,
    revisada: boolean
  ) => {
    setGuias((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              revisada:
                revisada &&
                obtenerBloqueos(item, prev).length === 0,
            }
          : item
      )
    );
  };

  const estaRevisada = (guia: GuiaImagen): boolean =>
    Boolean(
      guia.revisada &&
      obtenerBloqueos(guia, guias).length === 0
    );

  const puedeBuscarCliente = (guia: GuiaImagen): boolean =>
    Boolean(
      !bloqueosVisuales[guia.id] &&
      !(["autorizado", "incierto"].includes(autorizaciones[guia.id]?.estado ?? "")) &&
      guia.datos &&
      (
        guia.datos.destinatario.trim() ||
        guia.datos.telefono.trim()
      )
    );

  const identificacionVigente = (guia: GuiaImagen): boolean =>
    Boolean(
      guia.datos &&
      guia.identificacion &&
      guia.firmaCliente === firmaIdentificacion(guia.datos)
    );

  const buscarClientes = async (id?: string) => {
    if (procesandoRef.current) return;

    const lote = guias.filter(
      (guia) =>
        puedeBuscarCliente(guia) &&
        (id
          ? guia.id === id
          : !identificacionVigente(guia))
    );

    if (lote.length === 0) {
      setMensaje("No hay guias pendientes de identificar.");
      return;
    }

    procesandoRef.current = true;
    setOcupado(true);
    setMensaje("");

    const controlador = new AbortController();
    consultaClientesRef.current = controlador;

    let correctas = 0;
    let errores = 0;

    try {
      for (const [indice, guia] of lote.entries()) {
        if (controlador.signal.aborted) break;

        const datos = guia.datos;

        if (!datos) continue;

        const firma = firmaIdentificacion(datos);

        setProgresoClientes(
          `Consultando cliente ${indice + 1}/${lote.length}...`
        );

        setGuias((prev) =>
          prev.map((item) =>
            item.id === guia.id
              ? {
                  ...item,
                  identificacion: undefined,
                  firmaCliente: undefined,
                  clienteConfirmado: undefined,
                  errorCliente: undefined,
                }
              : item
          )
        );

        try {
          const resultado = await buscarClienteGuia(
            datos,
            controlador.signal
          );

          if (controlador.signal.aborted) break;

          setGuias((prev) =>
            prev.map((item) =>
              item.id === guia.id &&
              item.datos &&
              firmaIdentificacion(item.datos) === firma
                ? {
                    ...item,
                    identificacion: resultado,
                    firmaCliente: firma,
                    errorCliente: undefined,
                  }
                : item
            )
          );

          correctas++;

        } catch (error) {

          if (controlador.signal.aborted) break;

          errores++;

          const detalle =
            error instanceof Error
              ? error.message
              : "No se pudo identificar al cliente.";

          setGuias((prev) =>
            prev.map((item) =>
              item.id === guia.id &&
              item.datos &&
              firmaIdentificacion(item.datos) === firma
                ? {
                    ...item,
                    identificacion: undefined,
                    firmaCliente: undefined,
                    clienteConfirmado: undefined,
                    errorCliente: detalle,
                  }
                : item
            )
          );
        }
      }

      setMensaje(
        `${correctas} consultas completadas | ${errores} errores` +
        (controlador.signal.aborted
          ? " | Busqueda cancelada"
          : "")
      );

    } finally {

      consultaClientesRef.current = null;
      procesandoRef.current = false;
      setOcupado(false);
      setProgresoClientes("");
    }
  };

  const puedeConfirmarCliente = (
    guia: GuiaImagen,
    candidato: CandidatoERP
  ): boolean => {
    const resultado = guia.identificacion;

    if (
      !identificacionVigente(guia) ||
      !resultado ||
      resultado.resultadosRecortados ||
      !candidato.activo ||
      !candidato.nombre.trim() ||
      !/^\*{6}\d{4}$/.test(candidato.telefonoParcial) ||
      candidato.conflictos.length > 0 ||
      !["alta", "revision"].includes(candidato.nivel)
    ) {
      return false;
    }

    if (
      resultado.candidatos.filter(
        (item) => item.idCliente === candidato.idCliente
      ).length !== 1
    ) {
      return false;
    }

    if (resultado.estado === "coincidencia_alta") {
      return (
        resultado.sugeridoId === candidato.idCliente &&
        candidato.nivel === "alta"
      );
    }

    if (resultado.estado === "revision_manual") {
      return candidato.motivos.includes(
        "Nombre completo coincidente"
      );
    }

    return false;
  };

  const confirmacionVigente = (
    guia: GuiaImagen
  ): boolean => {
    const confirmado = guia.clienteConfirmado;

    if (
      !confirmado ||
      !guia.datos ||
      !identificacionVigente(guia) ||
      confirmado.firma !== firmaIdentificacion(guia.datos)
    ) {
      return false;
    }

    const candidato = guia.identificacion?.candidatos.find(
      (item) => item.idCliente === confirmado.idCliente
    );

    return Boolean(
      candidato &&
      puedeConfirmarCliente(guia, candidato) &&
      candidato.nombre === confirmado.nombre &&
      candidato.telefonoParcial === confirmado.telefonoParcial &&
      candidato.identidadFirmada === confirmado.identidadFirmada &&
      candidato.identidadExpiraEn === confirmado.identidadExpiraEn
    );
  };

  const confirmarCliente = (
    id: string,
    idCliente: number
  ) => {
    if (procesandoRef.current) return;

    const guia = guias.find((item) => item.id === id);

    const candidato = guia?.identificacion?.candidatos.find(
      (item) => item.idCliente === idCliente
    );

    if (
      !guia ||
      !guia.datos ||
      !candidato ||
      !puedeConfirmarCliente(guia, candidato)
    ) {
      setMensaje("No es posible confirmar este cliente.");
      return;
    }

    const firma = firmaIdentificacion(guia.datos);

    if (!window.confirm(
      "Confirmar cliente VIPACK:\n" +
      candidato.nombre +
      "\nID: " + candidato.idCliente +
      "\nWhatsApp: " + candidato.telefonoParcial +
      "\n\nVerifica que corresponde al cliente contratante." +
      "\nEsta confirmacion no autoriza envios."
    )) {
      return;
    }

    const confirmadoEn = new Date().toISOString();

    setGuias((prev) =>
      prev.map((item) => {
        if (
          item.id !== id ||
          !item.datos ||
          firmaIdentificacion(item.datos) !== firma
        ) {
          return item;
        }

        const actual = item.identificacion?.candidatos.find(
          (registro) => registro.idCliente === idCliente
        );

        if (
          !actual ||
          !puedeConfirmarCliente(item, actual) ||
          actual.nombre !== candidato.nombre ||
          actual.telefonoParcial !== candidato.telefonoParcial ||
          actual.identidadFirmada !== candidato.identidadFirmada ||
          actual.identidadExpiraEn !== candidato.identidadExpiraEn
        ) {
          return item;
        }

        return {
          ...item,
          clienteConfirmado: {
            idCliente: actual.idCliente,
            nombre: actual.nombre,
            telefonoParcial: actual.telefonoParcial,
            firma,
            confirmadoEn,
            identidadFirmada: actual.identidadFirmada,
            identidadExpiraEn: actual.identidadExpiraEn,
          },
        };
      })
    );
  };

  // Flujo automatico de lectura e identificacion.
  const ejecutarLecturaAutomaticaRef = useRef<() => void>(() => {});

  useEffect(() => {
    ejecutarLecturaAutomaticaRef.current = () => {
      if (ocupado || procesandoRef.current) return;

      const pendientesOCR = guias.filter(
        guia => !guia.ocr &&
          !guia.errorOCR &&
          !extraccionAutomaticaRef.current.has(guia.id)
      );

      if (pendientesOCR.length > 0) {
        pendientesOCR.forEach(
          guia => extraccionAutomaticaRef.current.add(guia.id)
        );

        void extraerDatos();
        return;
      }

      const pendiente = guias.find(guia =>
        puedeBuscarCliente(guia) &&
        !identificacionVigente(guia) &&
        !guia.errorCliente &&
        guia.datos &&
        !identificacionAutomaticaRef.current.has(
          guia.id + ":" + firmaIdentificacion(guia.datos)
        )
      );

      if (pendiente?.datos) {
        identificacionAutomaticaRef.current.add(
          pendiente.id + ":" + firmaIdentificacion(pendiente.datos)
        );

        void buscarClientes(pendiente.id);
      }
    };
  });

  useEffect(() => {
    ejecutarLecturaAutomaticaRef.current();
  }, [guias, ocupado]);

  // Vincular exclusivamente coincidencias exactas y unicas.
  const confirmarAutomaticamenteRef = useRef<() => void>(() => {});

  useEffect(() => {
    confirmarAutomaticamenteRef.current = () => {
      if (ocupado || procesandoRef.current) return;

      const pendientes = guias.filter(guia =>
        !guia.clienteConfirmado &&
        !confirmacionManualRef.current.has(guia.id) &&
        !bloqueosAutorizacion.current.has(guia.id) &&
        guia.identificacion?.estado === "coincidencia_alta" &&
        guia.identificacion.candidatos.length === 1 &&
        identificacionVigente(guia)
      );

      if (!pendientes.length) return;

      const confirmados = new Map<string, NonNullable<GuiaImagen["clienteConfirmado"]>>();

      for (const guia of pendientes) {
        const candidato = guia.identificacion?.candidatos[0];

        if (
          !guia.datos ||
          !candidato ||
          !puedeConfirmarCliente(guia, candidato) ||
          !candidato.motivos.includes("Nombre completo coincidente") ||
          !candidato.motivos.includes("Telefono registrado coincidente") ||
          !identidadFirmadaVigente(candidato, Date.now())
        ) continue;

        confirmados.set(guia.id, {
          idCliente: candidato.idCliente,
          nombre: candidato.nombre,
          telefonoParcial: candidato.telefonoParcial,
          firma: firmaIdentificacion(guia.datos),
          confirmadoEn: new Date().toISOString(),
          identidadFirmada: candidato.identidadFirmada,
          identidadExpiraEn: candidato.identidadExpiraEn
        });
      }

      if (!confirmados.size) return;

      setGuias(prev => prev.map(guia => {
        const confirmado = confirmados.get(guia.id);

        if (
          !confirmado ||
          guia.clienteConfirmado ||
          !guia.datos ||
          firmaIdentificacion(guia.datos) !== confirmado.firma
        ) return guia;

        return { ...guia, clienteConfirmado: confirmado };
      }));
    };
  });

  useEffect(() => {
    confirmarAutomaticamenteRef.current();
  }, [guias, ocupado]);

  const estadoIdentidadFirmada = (
    guia: GuiaImagen
  ): "pendiente" | "vigente" | "vencida" | "no_disponible" => {

    if (!confirmacionVigente(guia) || !guia.clienteConfirmado) {
      return "pendiente";
    }

    const candidato = guia.identificacion?.candidatos.find(
      item => item.idCliente === guia.clienteConfirmado?.idCliente
    );

    if (
      !candidato ||
      !candidato.identidadFirmada ||
      !candidato.identidadExpiraEn
    ) {
      return "no_disponible";
    }

    if (
      relojIdentidad > 0 &&
      identidadFirmadaVigente(candidato, relojIdentidad)
    ) {
      return "vigente";
    }

    return "vencida";
  };

  const quitarConfirmacion = (id: string) => {
    if (procesandoRef.current) return;
    confirmacionManualRef.current.add(id);

    setGuias((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, clienteConfirmado: undefined }
          : item
      )
    );
  };

  const gruposClientes = new Map<
    number,
    {
      nombre: string;
      telefonoParcial: string;
      guias: GuiaImagen[];
      inconsistente: boolean;
    }
  >();

  for (const guia of guias) {
    if (
      !confirmacionVigente(guia) ||
      !guia.clienteConfirmado
    ) {
      continue;
    }

    const cliente = guia.clienteConfirmado;

    const grupo = gruposClientes.get(cliente.idCliente);

    if (grupo) {
      if (
        grupo.nombre !== cliente.nombre ||
        grupo.telefonoParcial !== cliente.telefonoParcial
      ) {
        grupo.inconsistente = true;
      }

      grupo.guias.push(guia);
    } else {
      gruposClientes.set(cliente.idCliente, {
        nombre: cliente.nombre,
        telefonoParcial: cliente.telefonoParcial,
        guias: [guia],
        inconsistente: false,
      });
    }
  }

  const totalConfirmadas = guias.filter(
    confirmacionVigente
  ).length;

  const totalIdentidadesVigentes = guias.filter(
    guia => estadoIdentidadFirmada(guia) === "vigente"
  ).length;

  const totalConsultadas = guias.filter(
    identificacionVigente
  ).length;

  const totalCoincidenciasAltas = guias.filter(
    (guia) =>
      identificacionVigente(guia) &&
      guia.identificacion?.estado === "coincidencia_alta"
  ).length;

  const totalPendientesCliente = guias.filter(
    (guia) =>
      puedeBuscarCliente(guia) &&
      !identificacionVigente(guia)
  ).length;

  const etiquetasIdentificacion = {
    coincidencia_alta: "Coincidencia alta",
    revision_manual: "Requiere revision manual",
    conflicto: "Conflicto de identificacion",
    sin_coincidencia: "Sin coincidencias",
    bloqueado: "Cliente bloqueado",
  } as const;

  const totalRevisadas = guias.filter(estaRevisada).length;

  const totalDuplicadas = guias.filter(
    (guia) => esDuplicada(guia, guias)
  ).length;

  const grupoPreparado = (
    grupo: {
      guias: GuiaImagen[];
      inconsistente: boolean;
    }
  ): boolean =>
    !grupo.inconsistente &&
    grupo.guias.length > 0 &&
    grupo.guias.every(
      (guia) =>
        confirmacionVigente(guia) &&
        estaRevisada(guia)
    );

  const lotePreparado =
    guias.length > 0 &&
    totalConfirmadas === guias.length &&
    guias.every(estaRevisada) &&
    Array.from(gruposClientes.values()).every(
      grupoPreparado
    );

  const generarNotificacion = (
    grupo: {
      nombre: string;
      guias: GuiaImagen[];
    }
  ): string => {
    const primerNombre =
      grupo.nombre.trim().split(/\s+/)[0] || "";

    const nombre = primerNombre
      ? primerNombre.charAt(0).toUpperCase() +
        primerNombre.slice(1).toLowerCase()
      : "";

    const multiple = grupo.guias.length > 1;

    const lineas: string[] = [
      "📦 *VIPACK ENVÍOS | NOTIFICACIÓN DE ENVÍO*",
      "",
      nombre ? `Hola, ${nombre}. 😊` : "Hola. 😊",
      "",
      multiple
        ? "Te compartimos las guías de tus envíos."
        : "Te compartimos la guía de tu envío.",
    ];

    for (const [indice, guia] of grupo.guias.entries()) {
      const datos = guia.datos;

      if (!datos) continue;

      lineas.push("");

      if (multiple) {
        lineas.push(`*ENVÍO ${indice + 1}*`);
      }

      const destino =
        datos.ciudad.trim().toUpperCase() ===
        datos.estado.trim().toUpperCase()
          ? datos.ciudad
          : `${datos.ciudad}, ${datos.estado}`;

      lineas.push(
        `🚚 *Paquetería:* ${datos.paqueteria}`,
        `🔎 *Rastreo:* ${datos.rastreo}`,
        `📦 *Cantidad de cajas:* ${datos.cantidadCajas}`,
        `📍 *Destino:* ${destino}`
      );

      if (guia.servicio === "ocurre") {
        lineas.push(
          "🏢 *Servicio:* Ocurre",
          "Podrás recoger tu envío en la sucursal correspondiente cuando esté disponible."
        );
      } else if (guia.servicio === "domicilio") {
        lineas.push("🏠 *Servicio:* Domicilio");
      }
    }

    lineas.push(
      "",
      "⚠️ *IMPORTANTE*",
      "",
      multiple
        ? "Revisa cuidadosamente todos los datos que aparecen en las fotografías de tus guías."
        : "Revisa cuidadosamente todos los datos que aparecen en la fotografía de tu guía.",
      "",
      "Si detectas algún error, avísanos inmediatamente para solicitar la corrección correspondiente a la paquetería.",
      "",
      multiple
        ? "Te mantendremos informada sobre el seguimiento de tus envíos."
        : "Te mantendremos informada sobre el seguimiento de tu envío.",
      "",
      "¡Gracias por tu confianza! ❤️",
      "",
      "*VIPACK ENVÍOS*"
    );

    return lineas.join("\n");
  };

  const exportarExcelImagenes = async () => {
    if (
      procesandoRef.current ||
      !lotePreparado
    ) {
      return;
    }

    procesandoRef.current = true;
    setOcupado(true);

    try {
      const XLSX = await import("xlsx");

      const filas = guias.map((guia) => {
        const datos = guia.datos!;
        const cliente = guia.clienteConfirmado!;

        return {
          "ID cliente": cliente.idCliente,
          "Cliente VIPACK": cliente.nombre,
          "Destinatario": datos.destinatario,
          "Paqueteria": datos.paqueteria,
          "Rastreo": String(datos.rastreo),
          "Solicitud": String(datos.solicitud),
          "Cajas o bultos": datos.cantidadCajas,
          "Servicio": guia.servicio === "ocurre"
            ? "Ocurre"
            : "Domicilio",
          "Direccion": datos.direccion,
          "Colonia": datos.colonia,
          "Ciudad": datos.ciudad,
          "Estado": datos.estado,
          "Codigo postal": String(datos.codigoPostal),
          "Telefono de guia": String(datos.telefono),
          "Fecha de envio": datos.fechaEnvio,
          "Referencia": datos.referencia,
          "Archivo original": guia.archivo.name,
          "WhatsApp registrado parcial":
            cliente.telefonoParcial,
          "Confirmado en": cliente.confirmadoEn,
          "Estado de revision": "Revisada y vinculada",
          "Envio autorizado": "NO",
        };
      });

      const hoja = XLSX.utils.json_to_sheet(filas);

      hoja["!cols"] = [
        { wch: 12 },
        { wch: 35 },
        { wch: 35 },
        { wch: 18 },
        { wch: 20 },
        { wch: 22 },
        { wch: 16 },
        { wch: 15 },
        { wch: 45 },
        { wch: 25 },
        { wch: 25 },
        { wch: 25 },
        { wch: 16 },
        { wch: 20 },
        { wch: 18 },
        { wch: 25 },
        { wch: 40 },
        { wch: 28 },
        { wch: 30 },
        { wch: 25 },
        { wch: 20 },
      ];

      if (hoja["!ref"]) {
        hoja["!autofilter"] = {
          ref: hoja["!ref"],
        };
      }

      const resumen = XLSX.utils.json_to_sheet(
        Array.from(gruposClientes.entries()).map(
          ([idCliente, grupo]) => ({
            "ID cliente": idCliente,
            "Cliente": grupo.nombre,
            "Fotografias": grupo.guias.length,
            "Total cajas o bultos": grupo.guias.reduce(
              (total, guia) =>
                total + (guia.datos?.cantidadCajas ?? 0),
              0
            ),
            "WhatsApp parcial": grupo.telefonoParcial,
            "Envio autorizado": "NO",
          })
        )
      );

      resumen["!cols"] = [
        { wch: 14 },
        { wch: 40 },
        { wch: 16 },
        { wch: 24 },
        { wch: 24 },
        { wch: 24 },
      ];

      const libro = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(
        libro,
        hoja,
        "Guias"
      );

      XLSX.utils.book_append_sheet(
        libro,
        resumen,
        "Resumen clientes"
      );

      const fecha = new Date()
        .toISOString()
        .slice(0, 10);

      XLSX.writeFile(
        libro,
        `VIPACK-GUIAS-IMAGENES-${fecha}.xlsx`
      );

      setMensaje(
        `Excel generado: ${guias.length} guias | ${gruposClientes.size} clientes`
      );
    } catch {
      setMensaje(
        "No se pudo generar el Excel. Puedes reintentar."
      );
    } finally {
      procesandoRef.current = false;
      setOcupado(false);
    }
  };

  const copiarNotificacion = async (
    mensajeNotificacion: string
  ) => {
    try {
      await navigator.clipboard.writeText(
        mensajeNotificacion
      );

      setMensaje(
        "Notificacion copiada. No se ha enviado por WhatsApp."
      );
    } catch {
      setMensaje(
        "No se pudo copiar. Selecciona el texto manualmente."
      );
    }
  };

  const entradaPersistente = (
    guia: GuiaImagen
  ): EntradaConsultaPersistente | null => {

    if (
      !guia.datos ||
      !guia.clienteConfirmado ||
      !confirmacionVigente(guia) ||
      !estaRevisada(guia)
    ) {
      return null;
    }

    const paqueteria =
      guia.datos.paqueteria === "Paquetexpress"
        ? "paquetexpress"
        : guia.datos.paqueteria === "Castores"
          ? "castores"
          : null;

    if (!paqueteria) return null;

    return {
      idCliente: guia.clienteConfirmado.idCliente,
      paqueteria,
      rastreo: guia.datos.rastreo.trim(),
      sha256Imagen: guia.huella,
    };
  };

  const clavePersistente = (guia: GuiaImagen): string => {

    const entrada = entradaPersistente(guia);

    if (!entrada || !guia.datos) return "";

    return JSON.stringify([
      guia.id,
      entrada,
      guia.datos.cantidadCajas,
      guia.servicio,
      guia.datos.ciudad.trim(),
      guia.datos.estado.trim(),
      guia.clienteConfirmado?.confirmadoEn,
    ]);
  };

  const claveAlerta = (guia: GuiaImagen): string =>
    "vipack-guias-operacion-v1:" + guia.huella;

  const existeAlertaPersistente = (guia: GuiaImagen): boolean => {



    try {
      return window.localStorage.getItem(
        claveAlerta(guia)
      ) !== null;
    } catch {
      return true;
    }
  };

  const marcarOperacionPersistente = (guia: GuiaImagen): boolean => {

    try {

      window.localStorage.setItem(
        claveAlerta(guia),
        "pendiente"
      );

      if (
        window.localStorage.getItem(claveAlerta(guia))
        !== "pendiente"
      ) {
        return false;
      }

      setAlertasPersistentes(prev => ({
        ...prev,
        [guia.huella]: true
      }));

      return true;

    } catch {
      return false;
    }
  };

  const resolverAlertaPersistente = (guia: GuiaImagen) => {

    try {

      window.localStorage.removeItem(claveAlerta(guia));

      setAlertasPersistentes(prev => {
        const siguiente = { ...prev };
        delete siguiente[guia.huella];
        return siguiente;
      });

    } catch {
      setMensaje(
        "No se pudo retirar el bloqueo local. Requiere revision."
      );
    }
  };

  const consultaActual = (guia: GuiaImagen) =>
    consultasPersistentes[clavePersistente(guia)];

  const datosPersistentesCoinciden = (
    guia: GuiaImagen
  ): boolean => {

    const consulta = consultaActual(guia);

    if (!consulta || !guia.datos) return false;

    return coincidenDatosRegistrados(consulta, {
      cantidadBultos: guia.datos.cantidadCajas,
      servicio: guia.servicio,
      ciudad: guia.datos.ciudad,
      estado: guia.datos.estado,
    });
  };

  const consultarRegistroPersistente = async (
    guia: GuiaImagen
  ) => {

    if (procesandoRef.current) return;

    const entrada = entradaPersistente(guia);
    const clave = clavePersistente(guia);

    if (!entrada || !clave) return;

    procesandoRef.current = true;
    setOcupado(true);
    setMensaje("Consultando autorizacion anterior...");

    setImagenesVerificadas(prev => {
      const siguiente = { ...prev };
      delete siguiente[clave];
      return siguiente;
    });

    try {

      const resultado =
        await consultarAutorizacionPersistente(entrada);

      setConsultasPersistentes(prev => ({
        ...prev,
        [clave]: resultado
      }));

      if (resultado.tipo === "registro") {

        bloqueosAutorizacion.current.add(guia.id);
        setBloqueosVisuales(prev => ({
          ...prev,
          [guia.id]: true
        }));

        if (
          !resultado.requiereConciliacion &&
          guia.datos &&
          coincidenDatosRegistrados(resultado, {
            cantidadBultos: guia.datos.cantidadCajas,
            servicio: guia.servicio,
            ciudad: guia.datos.ciudad,
            estado: guia.datos.estado,
          })
        ) {
          resolverAlertaPersistente(guia);
        }

        setMensaje(
          "Registro localizado: " + resultado.estado +
          ". WhatsApp no enviado por esta consulta."
        );

      } else if (resultado.tipo === "sin_registro") {

        setMensaje(
          existeAlertaPersistente(guia)
            ? "No se encontro registro, pero existe una operacion pendiente de conciliacion. No repetir."
            : "No existe autorizacion anterior."
        );

      } else {

        setMensaje(resultado.mensaje);
      }

    } catch {

      setConsultasPersistentes(prev => ({
        ...prev,
        [clave]: {
          tipo: "error",
          mensaje: "Consulta interrumpida.",
          envioAutorizado: false
        }
      }));

    } finally {

      procesandoRef.current = false;
      setOcupado(false);
    }
  };

  const puedeCorregirCapturaLocal = (
    guia: GuiaImagen
  ): boolean => {
    const registro = consultaActual(guia);

    if (
      !guia.datos ||
      registro?.tipo !== "registro" ||
      registro.estado !== "autorizado" ||
      registro.intentos !== 0 ||
      registro.requiereConciliacion ||
      existeAlertaPersistente(guia) ||
      !bloqueosVisuales[guia.id] ||
      !confirmacionVigente(guia) ||
      !estaRevisada(guia)
    ) return false;

    const datos = registro.datosRegistrados;

    const destinoCoincide = coincidenDatosRegistrados(
      registro,
      {
        cantidadBultos: datos.cantidadBultos,
        servicio: datos.servicio,
        ciudad: guia.datos.ciudad,
        estado: guia.datos.estado,
      }
    );

    return destinoCoincide &&
      !datosPersistentesCoinciden(guia);
  };

  const corregirCapturaLocal = async (
    guia: GuiaImagen
  ) => {
    if (
      procesandoRef.current ||
      !puedeCorregirCapturaLocal(guia)
    ) return;

    const anterior = consultaActual(guia);
    const entrada = entradaPersistente(guia);
    const clave = clavePersistente(guia);

    if (
      anterior?.tipo !== "registro" ||
      !entrada ||
      !clave ||
      !guia.datos
    ) return;

    procesandoRef.current = true;
    setOcupado(true);

    try {
      const actual =
        await consultarAutorizacionPersistente(entrada);

      setConsultasPersistentes(prev => ({
        ...prev,
        [clave]: actual
      }));

      if (
        actual.tipo !== "registro" ||
        actual.idNotificacion !== anterior.idNotificacion ||
        actual.estado !== "autorizado" ||
        actual.intentos !== 0 ||
        actual.requiereConciliacion ||
        existeAlertaPersistente(guia)
      ) {
        setMensaje("Correccion detenida. El registro requiere revision.");
        return;
      }

      const datos = actual.datosRegistrados;

      if (!coincidenDatosRegistrados(actual, {
        cantidadBultos: datos.cantidadBultos,
        servicio: datos.servicio,
        ciudad: guia.datos.ciudad,
        estado: guia.datos.estado,
      })) {
        setMensaje("El destino presenta diferencias. Requiere revision independiente.");
        return;
      }

      if (!window.confirm(
        "Compara estos datos con la fotografia original:\n\n" +
        "Bultos: " + datos.cantidadBultos +
        "\nServicio: " + datos.servicio +
        "\nDestino: " + datos.destino +
        "\n\nConfirma solamente si coinciden con la fotografia." +
        "\nNo se modificara la autorizacion original."
      )) return;

      const corregida: GuiaImagen = {
        ...guia,
        servicio: datos.servicio,
        datos: {
          ...guia.datos,
          cantidadCajas: datos.cantidadBultos,
          servicio: datos.servicio,
        },
        revisada: true,
      };

      const nuevaClave = clavePersistente(corregida);

      if (
        !nuevaClave ||
        obtenerBloqueos(corregida, guias).length !== 0 ||
        !confirmacionVigente(corregida)
      ) {
        setMensaje("Correccion no aplicada. La guia no cumple todas las validaciones.");
        return;
      }

      bloqueosAutorizacion.current.add(guia.id);

      setBloqueosVisuales(prev => ({
        ...prev,
        [guia.id]: true
      }));

      setImagenesVerificadas(prev => {
        const siguiente = { ...prev };
        delete siguiente[clave];
        delete siguiente[nuevaClave];
        return siguiente;
      });

      setConsultasPersistentes(prev => {
        const siguiente = { ...prev };
        delete siguiente[clave];
        siguiente[nuevaClave] = actual;
        return siguiente;
      });

      setGuias(prev =>
        prev.map(item =>
          item.id === guia.id ? corregida : item
        )
      );

      setMensaje(
        "Captura local corregida. Autorizacion original conservada. " +
        "Verifica nuevamente la fotografia temporal."
      );

    } catch {
      setMensaje("No fue posible verificar la correccion.");
    } finally {
      procesandoRef.current = false;
      setOcupado(false);
    }
  };

  const puedeRecuperarImagen = (guia: GuiaImagen): boolean => {

    const registro = consultaActual(guia);

    return Boolean(
      registro?.tipo === "registro" &&
      registro.estado === "autorizado" &&
      registro.intentos === 0 &&
      registro.estadoImagen === "pendiente_verificacion" &&
      !registro.requiereConciliacion &&
      datosPersistentesCoinciden(guia) &&
      !existeAlertaPersistente(guia) &&
      ["image/jpeg", "image/png"].includes(guia.archivo.type) &&
      guia.archivo.size > 0 &&
      guia.archivo.size <= 4 * 1024 * 1024
    );
  };

  const recuperarFotografiaPersistente = async (
    guia: GuiaImagen, enLote = false) => {

    if (
      (!enLote && procesandoRef.current) ||
      !puedeRecuperarImagen(guia)
    ) return;

    const registro = consultaActual(guia);
    const entrada = entradaPersistente(guia);
    const clave = clavePersistente(guia);

    if (!registro || !entrada || !clave) return;

    if (!marcarOperacionPersistente(guia)) {
      setMensaje("No se pudo establecer el bloqueo de seguridad.");
      return;
    }

    procesandoRef.current = true;
    setOcupado(true);

    setMensaje("Verificando fotografia temporal...");

    try {

      const resultado = await recuperarImagenAutorizada({
        archivo: guia.archivo,
        idCliente: entrada.idCliente,
        sha256Imagen: entrada.sha256Imagen,
        registro,
      });

      if (resultado.tipo === "disponible") {

        const actual =
          await consultarAutorizacionPersistente(entrada);

        setConsultasPersistentes(prev => ({
          ...prev,
          [clave]: actual
        }));

        if (
          actual.tipo === "registro" &&
          actual.idNotificacion === resultado.idNotificacion &&
          actual.estado === "autorizado" &&
          actual.intentos === 0 &&
          actual.estadoImagen === "pendiente_verificacion" &&
          !actual.requiereConciliacion &&
          guia.datos &&
          coincidenDatosRegistrados(actual, {
            cantidadBultos: guia.datos.cantidadCajas,
            servicio: guia.servicio,
            ciudad: guia.datos.ciudad,
            estado: guia.datos.estado,
          })
        ) {

          setImagenesVerificadas(prev => ({
            ...prev,
            [clave]: actual.idNotificacion
          }));

          resolverAlertaPersistente(guia);

          setMensaje(
            resultado.imagenRecuperada
              ? "Fotografia original recuperada. WhatsApp no enviado."
              : "Fotografia temporal existente. WhatsApp no enviado."
          );

        } else {

          setMensaje(
            "El registro cambio. Requiere nueva conciliacion."
          );
        }

      } else {

        setConsultasPersistentes(prev => ({
          ...prev,
          [clave]: {
            tipo: "error",
            mensaje: resultado.mensaje,
            envioAutorizado: false
          }
        }));

        setMensaje(resultado.mensaje);
      }

    } catch {

      setMensaje(
        "Recuperacion incierta. Consultar antes de continuar."
      );

    } finally {

      if (!enLote) procesandoRef.current = false;
      if (!enLote) setOcupado(false);
    }
  };

  const verificarLoteFotografias = async () => {
    if (procesandoRef.current || !lotePreparado) return;

    const pendientes = guias.filter(
      guia => puedeRecuperarImagen(guia)
    );

    if (!pendientes.length) {
      setMensaje("No hay fotografias pendientes de verificacion.");
      return;
    }

    procesandoRef.current = true;
    setOcupado(true);

    let procesadas = 0;

    try {
      for (const guia of pendientes) {
        setMensaje(
          `Verificando fotografia ${procesadas + 1} de ${pendientes.length}...`
        );

        await recuperarFotografiaPersistente(guia, true);

        if (existeAlertaPersistente(guia)) {
          setMensaje(
            "Verificacion detenida. Revisar conciliacion pendiente."
          );
          return;
        }

        procesadas++;
      }

      setMensaje(
        `${procesadas} fotografias procesadas. Revisar su estado de verificacion. WhatsApp no enviado.`
      );
    } catch {
      setMensaje("Verificacion interrumpida. Revisar resultados.");
    } finally {
      procesandoRef.current = false;
      setOcupado(false);
    }
  };


  const consultarLotePersistente = async () => {
    if (procesandoRef.current || !lotePreparado) return;

    const pendientes = guias.filter(
      guia => entradaPersistente(guia) !== null
    );

    procesandoRef.current = true;
    setOcupado(true);

    let consultadas = 0;

    try {
      for (const guia of pendientes) {
        const entrada = entradaPersistente(guia);
        const clave = clavePersistente(guia);

        if (!entrada || !clave) break;

        setMensaje(
          `Consultando guia ${consultadas + 1} de ${pendientes.length}...`
        );

        const resultado =
          await consultarAutorizacionPersistente(entrada);

        setConsultasPersistentes(prev => ({
          ...prev,
          [clave]: resultado
        }));

        if (
          resultado.tipo === "registro" ||
          resultado.tipo === "conflicto"
        ) {
          bloqueosAutorizacion.current.add(guia.id);

          setBloqueosVisuales(prev => ({
            ...prev,
            [guia.id]: true
          }));
        }

        if (
          resultado.tipo !== "registro" &&
          resultado.tipo !== "sin_registro"
        ) {
          setMensaje(resultado.mensaje);
          return;
        }

        consultadas++;
      }

      setMensaje(
        `${consultadas} guias consultadas. WhatsApp no enviado.`
      );
    } catch {
      setMensaje("Consulta interrumpida. Revisar resultados.");
    } finally {
      procesandoRef.current = false;
      setOcupado(false);
    }
  };

  const puedeAutorizar = (guia: GuiaImagen) => {
    return !bloqueosVisuales[guia.id] &&
      consultaActual(guia)?.tipo === "sin_registro" &&
      !existeAlertaPersistente(guia) &&
      !(["autorizado", "incierto"].includes(autorizaciones[guia.id]?.estado ?? "")) &&
      estaRevisada(guia) && confirmacionVigente(guia) &&
      estadoIdentidadFirmada(guia) === "vigente" &&
      !gruposClientes.get(guia.clienteConfirmado!.idCliente)?.inconsistente &&
      ["image/jpeg", "image/png"].includes(guia.archivo.type) &&
      guia.archivo.size > 0 && guia.archivo.size <= 4 * 1024 * 1024 ;
  };
  const registrarAutorizacion = async (guia: GuiaImagen, enLote = false) => {
    if ((!enLote && procesandoRef.current) || !puedeAutorizar(guia)) return;
    const cliente = guia.clienteConfirmado;
    if (!cliente?.identidadFirmada || !cliente.identidadExpiraEn || !guia.datos) return;
    if (!enLote && !window.confirm("Preparar guia para " + cliente.nombre + "? No se enviara WhatsApp.")) return;
    const entrada = entradaPersistente(guia);
    const clave = clavePersistente(guia);

    if (!entrada || !clave) return;

    procesandoRef.current = true;
    setOcupado(true);
    setMensaje("Revalidando autorizacion anterior...");

    try {
      const consulta = await consultarAutorizacionPersistente(entrada);

      setConsultasPersistentes(prev => ({
        ...prev,
        [clave]: consulta
      }));

      if (consulta.tipo !== "sin_registro") {
        if (consulta.tipo === "registro" || consulta.tipo === "conflicto") {
          bloqueosAutorizacion.current.add(guia.id);
          setBloqueosVisuales(prev => ({
            ...prev,
            [guia.id]: true
          }));
        }

        setMensaje("Registro detenido. La consulta actual no permite una nueva autorizacion.");
        return;
      }

      if (
        existeAlertaPersistente(guia) ||
        estadoIdentidadFirmada(guia) !== "vigente"
      ) {
        setMensaje("Registro detenido. Revisar identidad o conciliacion.");
        return;
      }

      if (!marcarOperacionPersistente(guia)) {
        setMensaje("No se pudo establecer el bloqueo de seguridad.");
        return;
      }
    } catch {
      setMensaje("No se pudo revalidar la autorizacion. Registro detenido.");
      return;
    } finally {
      if (!enLote) procesandoRef.current = false;
      if (!enLote) setOcupado(false);
    }

    procesandoRef.current = true;
    bloqueosAutorizacion.current.add(guia.id);
    setBloqueosVisuales(prev => ({
      ...prev,
      [guia.id]: true
    }));
    setOcupado(true);
    setMensaje("Registrando autorizacion...");
    try {
      const resultado = await autorizarGuiaImagen({
        archivo: guia.archivo, huella: guia.huella, datos: guia.datos,
        cliente: { ...cliente, identidadFirmada: cliente.identidadFirmada, identidadExpiraEn: cliente.identidadExpiraEn },
        consentimiento: { revisionConfirmada: true }
      });
      setAutorizaciones(prev => ({ ...prev, [guia.id]: resultado }));
      setConsultasPersistentes(prev => {
        const siguiente = { ...prev };
        delete siguiente[clavePersistente(guia)];
        return siguiente;
      });
      if (resultado.estado === "rechazado") {
        bloqueosAutorizacion.current.delete(guia.id);
        setBloqueosVisuales(prev => {
          const siguiente = { ...prev };
          delete siguiente[guia.id];
          return siguiente;
        });
        setMensaje("Registro rechazado. Consultar antes de continuar.");
      }
      setMensaje(resultado.estado === "autorizado" ? "Guia preparada. WhatsApp no enviado." : resultado.mensaje);
    } catch {
      setAutorizaciones(prev => ({ ...prev, [guia.id]: { estado: "incierto", mensaje: "Registro incierto. Requiere conciliacion.", envioAutorizado: false } }));
      setMensaje("Registro incierto. No reintentar.");
    } finally {
      if (!enLote) procesandoRef.current = false;
      if (!enLote) setOcupado(false);
    }
  };

  const prepararLoteGuias = async () => {
    if (procesandoRef.current || !lotePreparado) return;

    const pendientes = guias.filter(
      guia => puedeAutorizar(guia)
    );

    if (!pendientes.length) {
      setMensaje("No hay guias nuevas disponibles para preparar.");
      return;
    }

    if (!window.confirm(
      `Preparar ${pendientes.length} guias? No se enviara WhatsApp.`
    )) return;

    procesandoRef.current = true;
    setOcupado(true);

    let preparadas = 0;

    try {
      for (const guia of pendientes) {
        const entrada = entradaPersistente(guia);
        const clave = clavePersistente(guia);

        if (!entrada || !clave) {
          setMensaje("Lote detenido: identidad incompleta.");
          return;
        }

        setMensaje(
          `Preparando ${preparadas + 1} de ${pendientes.length}...`
        );

        await registrarAutorizacion(guia, true);

        const registro =
          await consultarAutorizacionPersistente(entrada);

        setConsultasPersistentes(prev => ({
          ...prev,
          [clave]: registro
        }));

        if (
          registro.tipo !== "registro" ||
          registro.estado !== "autorizado" ||
          registro.intentos !== 0 ||
          registro.requiereConciliacion ||
          !guia.datos ||
          !coincidenDatosRegistrados(registro, {
            cantidadBultos: guia.datos.cantidadCajas,
            servicio: guia.servicio,
            ciudad: guia.datos.ciudad,
            estado: guia.datos.estado
          })
        ) {
          setMensaje(
            `Lote detenido. ${preparadas} guias preparadas. Revisar la guia pendiente.`
          );
          return;
        }

        preparadas++;
      }

      setMensaje(
        `${preparadas} guias preparadas. WhatsApp no enviado.`
      );
    } catch {
      setMensaje(
        "Preparacion interrumpida. Consultar registros antes de continuar."
      );
    } finally {
      procesandoRef.current = false;
      setOcupado(false);
    }
  };


  const puedeEnviarGuia = (guia: GuiaImagen): boolean => {
    const registro = consultaActual(guia);

    return Boolean(
      registro?.tipo === "registro" &&
      registro.estado === "autorizado" &&
      registro.intentos === 0 &&
      !registro.requiereConciliacion &&
      registro.estadoImagen === "pendiente_verificacion" &&
      datosPersistentesCoinciden(guia) &&
      confirmacionVigente(guia) &&
      estaRevisada(guia) &&
      !existeAlertaPersistente(guia) &&
      imagenesVerificadas[clavePersistente(guia)] ===
        registro.idNotificacion
    );
  };

  const loteEnviable =
    lotePreparado &&
    guias.every(guia =>
      ["image/jpeg", "image/png"].includes(guia.archivo.type) &&
      guia.archivo.size > 0 &&
      guia.archivo.size <= 4 * 1024 * 1024
    );

  const enviarGuiasWhatsApp = async () => {
    if (procesandoRef.current || !loteEnviable) return;

    // El clic en Enviar inicia la operación sin otro permiso.

    procesandoRef.current = true;
    setOcupado(true);


    const renovarIdentificacion = async (
      guia: GuiaImagen
    ): Promise<GuiaImagen> => {
      const confirmado = guia.clienteConfirmado;

      if (!guia.datos || !confirmado) {
        throw new Error("Falta identificar al cliente de la guia.");
      }

      const identificacion = await buscarClienteGuia(guia.datos);
      const candidatos = identificacion.candidatos.filter(
        item => item.idCliente === confirmado.idCliente
      );
      const candidato = candidatos[0];

      const actualizada: GuiaImagen = {
        ...guia,
        identificacion,
        firmaCliente: firmaIdentificacion(guia.datos),
      };

      if (
        candidatos.length !== 1 ||
        !candidato ||
        candidato.nombre !== confirmado.nombre ||
        candidato.telefonoParcial !== confirmado.telefonoParcial ||
        !puedeConfirmarCliente(actualizada, candidato) ||
        !identidadFirmadaVigente(candidato, Date.now())
      ) {
        throw new Error(
          "No se pudo verificar al mismo cliente para la guia " +
          guia.datos.rastreo + ". Revisa sus datos."
        );
      }

      return {
        ...actualizada,
        clienteConfirmado: {
          ...confirmado,
          identidadFirmada: candidato.identidadFirmada,
          identidadExpiraEn: candidato.identidadExpiraEn,
        },
      };
    };

    let aceptadas = 0;
    let duplicadas = 0;

    try {
      setMensaje("Verificando clientes y disponibilidad del servicio...");

      for (const guiaOriginal of guias) {
        const guia = await renovarIdentificacion(guiaOriginal);
        const entrada = entradaPersistente(guia);
        const cliente = guia.clienteConfirmado;
        const expira = Date.parse(cliente?.identidadExpiraEn || "");

        if (
          !entrada ||
          !cliente ||
          !Number.isFinite(expira) ||
          expira <= Date.now()
        ) {
          setMensaje("Revisar identidad del cliente.");
          return;
        }

        const consulta = await consultarAutorizacionPersistente(entrada);

        setConsultasPersistentes(prev => ({
          ...prev,
          [clavePersistente(guia)]: consulta
        }));

        if (
          consulta.tipo === "registro" &&
          consulta.intentos === 1 &&
          !consulta.requiereConciliacion &&
          ["aceptado", "enviado", "entregado"].includes(consulta.estado)
        ) {
          resolverAlertaPersistente(guia);
          continue;
        }

        if (
          existeAlertaPersistente(guia) ||
          (
            consulta.tipo !== "sin_registro" &&
            !(
              consulta.tipo === "registro" &&
              consulta.estado === "autorizado" &&
              consulta.intentos === 0 &&
              !consulta.requiereConciliacion &&
              consulta.estadoImagen === "pendiente_verificacion" &&
              coincidenDatosRegistrados(consulta, {
                cantidadBultos: guia.datos?.cantidadCajas ?? null,
                servicio: guia.servicio,
                ciudad: guia.datos?.ciudad || "",
                estado: guia.datos?.estado || ""
              })
            )
          )
        ) {
          setMensaje("Revisar historial de la guia " + entrada.rastreo);
          return;
        }

        const previa = await fetch(
          "/api/guias-imagenes/enviar?idCliente=" +
            encodeURIComponent(String(entrada.idCliente)),
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store"
          }
        );

        const estado = await previa.json();

        if (
          !previa.ok ||
          estado.success !== true ||
          estado.disponible !== true ||
          estado.idCliente !== entrada.idCliente
        ) {
          setMensaje(
            typeof estado.error === "string"
              ? estado.error
              : "Servicio no disponible."
          );
          return;
        }
      }

      for (const guiaOriginal of guias) {
        const guia = await renovarIdentificacion(guiaOriginal);
        const entrada = entradaPersistente(guia);
        const clave = clavePersistente(guia);
        const cliente = guia.clienteConfirmado;
        const datos = guia.datos;

        if (!entrada || !clave || !datos ||
            !cliente?.identidadFirmada ||
            !cliente.identidadExpiraEn) {
          setMensaje("Revisar datos del cliente.");
          return;
        }

        const coinciden = (registro: ResultadoConsultaPersistente) =>
          coincidenDatosRegistrados(registro, {
            cantidadBultos: datos.cantidadCajas,
            servicio: guia.servicio,
            ciudad: datos.ciudad,
            estado: datos.estado
          });

        const consultar = async () => {
          const resultado =
            await consultarAutorizacionPersistente(entrada);

          setConsultasPersistentes(prev => ({
            ...prev,
            [clave]: resultado
          }));

          return resultado;
        };

        setMensaje("Consultando guia " + entrada.rastreo);

        let registro = await consultar();

        if (
          registro.tipo === "registro" &&
          registro.intentos === 1 &&
          !registro.requiereConciliacion &&
          ["aceptado", "enviado", "entregado"].includes(registro.estado)
        ) {
          resolverAlertaPersistente(guia);
          duplicadas++;
          continue;
        }

        if (existeAlertaPersistente(guia)) {
          setMensaje("Guia " + entrada.rastreo +
            ": requiere atencion de la administradora.");
          return;
        }

        if (registro.tipo === "sin_registro") {
          if ((!Number.isFinite(Date.parse(cliente.identidadExpiraEn)) || Date.parse(cliente.identidadExpiraEn) <= Date.now())) {
            setMensaje("Identidad vencida. Consultar cliente nuevamente.");
            return;
          }

          if (!marcarOperacionPersistente(guia)) {
            setMensaje("No se pudo establecer el bloqueo.");
            return;
          }

          setMensaje("Preparando guia " + entrada.rastreo);

          const resultado = await autorizarGuiaImagen({
            archivo: guia.archivo,
            huella: guia.huella,
            datos,
            cliente: {
              ...cliente,
              identidadFirmada: cliente.identidadFirmada,
              identidadExpiraEn: cliente.identidadExpiraEn
            },
            consentimiento: { revisionConfirmada: true }
          });

          setAutorizaciones(prev => ({
            ...prev,
            [guia.id]: resultado
          }));

          if (resultado.estado !== "autorizado") {
            setMensaje(resultado.mensaje);
            return;
          }

          registro = await consultar();
        }

        if (
          registro.tipo !== "registro" ||
          registro.estado !== "autorizado" ||
          registro.intentos !== 0 ||
          registro.requiereConciliacion ||
          registro.estadoImagen !== "pendiente_verificacion" ||
          !coinciden(registro)
        ) {
          setMensaje("Guia " + entrada.rastreo +
            ": requiere revision.");
          return;
        }

        bloqueosAutorizacion.current.add(guia.id);
        setBloqueosVisuales(prev => ({
          ...prev,
          [guia.id]: true
        }));

        if (!marcarOperacionPersistente(guia)) return;

        setMensaje("Verificando fotografia " + entrada.rastreo);

        const imagen = await recuperarImagenAutorizada({
          archivo: guia.archivo,
          idCliente: entrada.idCliente,
          sha256Imagen: entrada.sha256Imagen,
          registro
        });

        if (imagen.tipo !== "disponible") {
          setMensaje(imagen.mensaje);
          return;
        }

        const actual = await consultar();

        if (
          actual.tipo !== "registro" ||
          actual.idNotificacion !== registro.idNotificacion || actual.idNotificacion !== imagen.idNotificacion ||
          actual.estado !== "autorizado" ||
          actual.intentos !== 0 ||
          actual.requiereConciliacion ||
          actual.estadoImagen !== "pendiente_verificacion" ||
          !coinciden(actual)
        ) {
          setMensaje("Autorizacion modificada. Envio detenido.");
          return;
        }

        setMensaje("Enviando guia " + entrada.rastreo);

        const respuesta = await fetch(
          "/api/guias-imagenes/enviar",
          {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              idNotificacion: actual.idNotificacion,
              idCliente: entrada.idCliente,
              sha256Imagen: entrada.sha256Imagen,
              confirmarEnvio: true
            })
          }
        );

        const resultado = await respuesta.json();

        if (
          !respuesta.ok ||
          resultado.success !== true ||
          resultado.idNotificacion !== actual.idNotificacion ||
          resultado.estado !== "aceptado" ||
          resultado.twilioAceptado !== true ||
          resultado.whatsappConfirmado !== false ||
          resultado.requiereConciliacion !== false
        ) {
          setMensaje("Envio detenido. Consultar historial. No reenviar.");
          return;
        }

        const final = await consultar();

        if (
          final.tipo !== "registro" ||
          final.idNotificacion !== actual.idNotificacion ||
          final.intentos !== 1 ||
          final.requiereConciliacion ||
          !["aceptado", "enviado", "entregado"].includes(final.estado)
        ) {
          setMensaje("Envio aceptado. Requiere conciliacion.");
          return;
        }

        resolverAlertaPersistente(guia);
        aceptadas++;
      }

      setMensaje(
        aceptadas + " guias aceptadas por Twilio. Entrega pendiente de confirmar. | " +
        duplicadas + " guias previamente procesadas."
      );

    } catch (error) {
      setMensaje(
        (error instanceof Error ? error.message : "Operacion interrumpida.") +
        " Guias aceptadas: " + aceptadas +
        ". Consulta el historial antes de reintentar."
      );
    } finally {
      procesandoRef.current = false;
      setOcupado(false);
    }
  };

  const campos: {
    clave:
      | "rastreo"
      | "solicitud"
      | "destinatario"
      | "direccion"
      | "colonia"
      | "ciudad"
      | "estado"
      | "codigoPostal"
      | "telefono"
      | "fechaEnvio"
      | "referencia";
    etiqueta: string;
  }[] = [
    { clave: "rastreo", etiqueta: "Numero de rastreo" },
    { clave: "destinatario", etiqueta: "Destinatario" },
    { clave: "telefono", etiqueta: "Telefono de la clienta" },
    { clave: "ciudad", etiqueta: "Ciudad" },
    { clave: "estado", etiqueta: "Estado" },
  ];

  return (
    <section
      className="mt-8 rounded-2xl border border-blue-200 bg-white p-5"
      onPaste={(event) => {
        const archivos = Array.from(event.clipboardData.files);

        if (archivos.length) {
          event.preventDefault();
          void agregarImagenes(archivos);
        }
      }}
    >
      <h2 className="text-xl font-bold text-[#072c74]">
        Digitalizacion inteligente de guias
      </h2>

      <p className="mt-1 text-sm text-gray-500">
        Paquetexpress y Castores
      </p>

      <div
        tabIndex={0}
        onDragOver={(event) => {
          event.preventDefault();
          setArrastrando(true);
        }}
        onDragLeave={() => setArrastrando(false)}
        onDrop={(event) => {
          event.preventDefault();
          setArrastrando(false);

          void agregarImagenes(
            Array.from(event.dataTransfer.files)
          );
        }}
        className={`mt-5 rounded-xl border-2 border-dashed p-8 text-center ${
          arrastrando
            ? "border-blue-600 bg-blue-50"
            : "border-gray-300 bg-gray-50"
        }`}
      >
        <p className="font-semibold text-gray-800">
          Arrastra aqui las fotografias de tus guias
        </p>

        <p className="mt-2 text-sm text-gray-500">
          JPG, PNG o WEBP. Maximo 10 MB por imagen.
        </p>

        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(event) => {
            const archivos = Array.from(
              event.target.files ?? []
            );

            event.target.value = "";

            void agregarImagenes(archivos);
          }}
        />

        <button
          type="button"
          disabled={ocupado}
          onClick={() => inputRef.current?.click()}
          className="mt-4 rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white disabled:opacity-50"
        >
          Seleccionar imagenes
        </button>

        <p className="mt-3 text-sm text-gray-500">
          Tambien puedes hacer clic aqui y pegar con Ctrl + V.
        </p>
      </div>

      {progresoOCR && (
        <p
          role="status"
          className="mt-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-800"
        >
          {progresoOCR}
        </p>
      )}

      {progresoClientes && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 p-3">
          <p role="status" className="text-sm text-blue-800">
            {progresoClientes}
          </p>

          <button
            type="button"
            onClick={() => consultaClientesRef.current?.abort()}
            className="rounded-lg border bg-white px-3 py-2 text-xs text-red-700"
          >
            Cancelar busqueda
          </button>
        </div>
      )}

      {mensaje && (
        <p role="status" className="mt-3 text-sm text-blue-800">
          {mensaje}
        </p>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-green-50 p-3">
          <p className="text-xs text-green-800">
            Guias revisadas
          </p>
          <p className="text-2xl font-bold">
            {totalRevisadas}/{guias.length}
          </p>
        </div>

        <div className="rounded-xl bg-red-50 p-3">
          <p className="text-xs text-red-800">
            Fotografias con rastreo duplicado
          </p>
          <p className="text-2xl font-bold">
            {totalDuplicadas}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-3">
        <div className="rounded-xl bg-blue-50 p-3">
          <p className="text-xs text-blue-800">Fotografias</p>
          <p className="text-2xl font-bold">{guias.length}</p>
        </div>

        <div className="rounded-xl bg-amber-50 p-3">
          <p className="text-xs text-amber-800">
            Servicio pendiente
          </p>
          <p className="text-2xl font-bold">{pendientes}</p>
        </div>

        <div className="rounded-xl bg-green-50 p-3">
          <p className="text-xs text-green-800">
            Servicio asignado
          </p>
          <p className="text-2xl font-bold">
            {guias.length - pendientes}
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-blue-50 p-3">
          <p className="text-xs text-blue-800">
            Guias consultadas
          </p>
          <p className="text-2xl font-bold">
            {totalConsultadas}/{guias.length}
          </p>
        </div>

        <div className="rounded-xl bg-green-50 p-3">
          <p className="text-xs text-green-800">
            Coincidencias altas
          </p>
          <p className="text-2xl font-bold">
            {totalCoincidenciasAltas}
          </p>
        </div>

        <div className="rounded-xl bg-amber-50 p-3">
          <p className="text-xs text-amber-800">
            Pendientes de consulta
          </p>
          <p className="text-2xl font-bold">
            {totalPendientesCliente}
          </p>
        </div>
      </div>

      <button
        type="button"
        disabled={ocupado || totalPendientesCliente === 0}
        onClick={() => void buscarClientes()}
        className="mt-3 rounded-xl bg-[#072c74] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50"
      >
        Identificar todos los clientes pendientes
      </button>

      {guias.length > 0 && (
        <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm">
          <p className="font-semibold text-[#072c74]">
            Identidades firmadas vigentes: {totalIdentidadesVigentes}/{guias.length}
          </p>
          <p className="mt-1 text-xs text-gray-600">
            Revisa los datos antes de enviar.
          </p>
        </div>
      )}

      {guias.length > 0 && (
        <>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={ocupado || Object.values(bloqueosVisuales).some(Boolean) || Object.values(autorizaciones).some(a => a.estado !== "rechazado")}
              onClick={() => asignarServicio("domicilio")}
              className="rounded-lg border px-3 py-2 text-sm"
            >
              Todas a domicilio
            </button>

            <button
              type="button"
              disabled={ocupado || Object.values(bloqueosVisuales).some(Boolean) || Object.values(autorizaciones).some(a => a.estado !== "rechazado")}
              onClick={() => asignarServicio("ocurre")}
              className="rounded-lg border px-3 py-2 text-sm"
            >
              Todas ocurre
            </button>

            <button
              type="button"
              disabled={ocupado || Object.values(bloqueosVisuales).some(Boolean) || Object.values(autorizaciones).some(a => a.estado !== "rechazado")}
              onClick={limpiar}
              className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600"
            >
              Limpiar lote
            </button>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {guias.map((guia, index) => (
              <article
                key={guia.id}
                className="overflow-hidden rounded-xl border bg-white p-3"
              >
                <button
                  type="button"
                  className="block w-full"
                  onClick={() => setVistaActiva(guia.vista)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={guia.vista}
                    alt={`Guia ${index + 1}`}
                    className="h-48 w-full rounded-lg bg-gray-100 object-contain"
                  />
                </button>

                <p className="mt-2 font-semibold">
                  Guia {index + 1}
                </p>

                <p className="truncate text-xs text-gray-500">
                  {guia.archivo.name}
                </p>

                <fieldset disabled={ocupado || Boolean(bloqueosVisuales[guia.id]) || ["autorizado", "incierto"].includes(autorizaciones[guia.id]?.estado ?? "")} className="min-w-0">
                {guia.ocr && (
                  <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3">
                    <p className="text-sm font-semibold text-blue-900">
                      {guia.ocr.paqueteria || "Paqueteria no identificada"}
                    </p>

                    <p className="mt-1 text-xs text-gray-600">
                      Confianza OCR: {guia.ocr.confianza}%
                    </p>

                    <label className="mt-2 block text-xs font-semibold">
                      Texto reconocido
                    </label>

                    <textarea
                      disabled={ocupado}
                      value={guia.ocr.texto}
                      rows={8}
                      onChange={(event) => {
                        const texto = event.target.value;

                        setGuias((prev) =>
                          prev.map((item) =>
                            item.id === guia.id && item.ocr
                              ? {
                                  ...item,
                                  revisada: false,
                                  identificacion: undefined,
                                  firmaCliente: undefined,
                                  clienteConfirmado: undefined,
                                  errorCliente: undefined,
                                  ocr: {
                                    ...item.ocr,
                                    texto,
                                  },
                                }
                              : item
                          )
                        );
                      }}
                      className="mt-1 w-full rounded border bg-white p-2 text-xs"
                    />

                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Se reemplazaran los campos editados con los datos del texto OCR. Continuar?"
                          )
                        ) {
                          reprocesarTexto(guia.id);
                        }
                      }}
                      className="mt-2 rounded border bg-white px-3 py-2 text-xs"
                    >
                      Reprocesar texto OCR
                    </button>

                    <details className="mt-2 text-xs">
                      <summary className="cursor-pointer">
                        Consultar texto OCR original
                      </summary>
                      <pre className="mt-2 whitespace-pre-wrap break-words">
                        {guia.textoOriginalOCR}
                      </pre>
                    </details>
                  </div>
                )}

                {guia.datos && (
                  <div className="mt-3 space-y-3 rounded-xl border border-gray-200 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-[#072c74]">
                        Datos de la guia
                      </p>

                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${
                          estaRevisada(guia)
                            ? "bg-green-100 text-green-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {estaRevisada(guia)
                          ? "Revisada"
                          : "Por validar"}
                      </span>
                    </div>

                    <label className="block text-xs font-medium">
                      Paqueteria

                      <select
                        disabled={ocupado}
                        value={guia.datos.paqueteria}
                        onChange={(event) =>
                          actualizarDatos(guia.id, {
                            paqueteria:
                              event.target.value as PaqueteriaGuia,
                            rastreo: "",
                          })
                        }
                        className="mt-1 w-full rounded border bg-white p-2 text-sm"
                      >
                        <option value="">Seleccionar</option>
                        <option value="Paquetexpress">
                          Paquetexpress
                        </option>
                        <option value="Castores">
                          Castores
                        </option>
                      </select>
                    </label>

                    {campos.map((campo) => (
                      <label
                        key={campo.clave}
                        className="block text-xs font-medium"
                      >
                        {campo.etiqueta}

                        <input
                          type="text"
                          disabled={ocupado}
                          value={guia.datos?.[campo.clave] ?? ""}
                          onChange={(event) =>
                            actualizarDatos(guia.id, {
                              [campo.clave]: event.target.value,
                            })
                          }
                          className="mt-1 w-full rounded border bg-white p-2 text-sm"
                        />
                      </label>
                    ))}

                    <label className="block text-xs font-medium">
                      Cantidad de cajas o bultos

                      <input
                        type="number"
                        min={1}
                        step={1}
                        disabled={ocupado}
                        value={guia.datos.cantidadCajas ?? ""}
                        onChange={(event) =>
                          actualizarDatos(guia.id, {
                            cantidadCajas:
                              event.target.value === ""
                                ? null
                                : Number(event.target.value),
                          })
                        }
                        className="mt-1 w-full rounded border bg-white p-2 text-sm"
                      />
                    </label>

                    {obtenerBloqueos(guia, guias).length > 0 && (
                      <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                        <p className="font-semibold">
                          Pendientes de revision
                        </p>

                        <ul className="mt-1 list-disc space-y-1 pl-4">
                          {obtenerBloqueos(guia, guias).map(
                            (aviso) => (
                              <li key={aviso}>{aviso}</li>
                            )
                          )}
                        </ul>
                      </div>
                    )}

                    <details className="text-xs text-gray-600">
                      <summary className="cursor-pointer">
                        Advertencias originales del extractor
                      </summary>

                      <ul className="mt-1 list-disc space-y-1 pl-4">
                        {guia.datos.advertencias.map(
                          (aviso, indice) => (
                            <li key={indice}>{aviso}</li>
                          )
                        )}
                      </ul>
                    </details>

                    <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs">

                      <p className="font-semibold text-[#072c74]">
                        Cliente VIPACK
                      </p>

                      {confirmacionVigente(guia) && (
                        <div
                          role="status"
                          className={`rounded-lg p-2 ${
                            estadoIdentidadFirmada(guia) === "vigente"
                              ? "bg-green-100 text-green-800"
                              : "bg-amber-100 text-amber-900"
                          }`}
                        >
                          {estadoIdentidadFirmada(guia) === "vigente"
                            ? "Cliente identificado. Listo para continuar con el envio."
                            : estadoIdentidadFirmada(guia) === "vencida"
                              ? "Cliente identificado. La verificacion se renovara automaticamente al enviar."
                              : "La identificacion se comprobara automaticamente al enviar."}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={
                          ocupado ||
                          !puedeBuscarCliente(guia)
                        }
                        onClick={() =>
                          void buscarClientes(guia.id)
                        }
                        className="w-full rounded-lg bg-[#072c74] px-3 py-2 font-semibold text-white disabled:opacity-50"
                      >
                        {identificacionVigente(guia)
                          ? "Consultar nuevamente"
                          : "Buscar cliente en VIPACK"}
                      </button>

                      {guia.errorCliente && (
                        <p
                          role="alert"
                          className="rounded-lg bg-red-50 p-2 text-red-800"
                        >
                          {guia.errorCliente}
                        </p>
                      )}

                      {identificacionVigente(guia) &&
                        guia.identificacion && (
                          <div className="space-y-2">

                            <p
                              className={`rounded-lg p-2 font-semibold ${
                                guia.identificacion.estado ===
                                "coincidencia_alta"
                                  ? "bg-green-100 text-green-800"
                                  : guia.identificacion.estado ===
                                      "revision_manual"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-red-100 text-red-800"
                              }`}
                            >
                              {
                                etiquetasIdentificacion[
                                  guia.identificacion.estado
                                ]
                              }
                            </p>

                            <p className="text-gray-600">
                              Candidatos encontrados:{" "}
                              {
                                guia.identificacion.totalCandidatos
                              }
                            </p>

                            {guia.identificacion.resultadosRecortados && (
                              <p className="text-amber-800">
                                Se muestran los primeros 20 candidatos.
                                Existen resultados adicionales.
                              </p>
                            )}

                            <div className="max-h-96 space-y-2 overflow-y-auto">

                              {guia.identificacion.candidatos.map(
                                (candidato, indice) => (
                                  <div
                                    key={`${candidato.idCliente}-${indice}`}
                                    className="space-y-1 rounded-lg border bg-white p-3"
                                  >

                                    {guia.identificacion?.sugeridoId ===
                                      candidato.idCliente && (
                                      <p className="font-semibold text-green-700">
                                        Cliente sugerido
                                      </p>
                                    )}

                                    <p className="font-semibold text-gray-900">
                                      {candidato.nombre}
                                    </p>

                                    <p>
                                      ID cliente: {candidato.idCliente}
                                    </p>

                                    <p>
                                      WhatsApp registrado:{" "}
                                      {candidato.telefonoParcial ||
                                        "No disponible"}
                                    </p>

                                    <p>
                                      Puntuacion: {candidato.puntuacion}/100
                                    </p>

                                    <p
                                      className={
                                        candidato.activo
                                          ? "text-green-700"
                                          : "text-red-700"
                                      }
                                    >
                                      {candidato.activo
                                        ? "Cliente activo"
                                        : "Cliente inactivo"}
                                    </p>

                                    {candidato.motivos.length > 0 && (
                                      <ul className="list-disc space-y-1 pl-4 text-gray-700">
                                        {candidato.motivos.map(
                                          (motivo, i) => (
                                            <li key={i}>{motivo}</li>
                                          )
                                        )}
                                      </ul>
                                    )}

                                    {puedeConfirmarCliente(guia, candidato) && (
                                      <button
                                        type="button"
                                        disabled={
                                          ocupado ||
                                          (
                                            confirmacionVigente(guia) &&
                                            guia.clienteConfirmado?.idCliente ===
                                              candidato.idCliente
                                          )
                                        }
                                        onClick={() =>
                                          confirmarCliente(
                                            guia.id,
                                            candidato.idCliente
                                          )
                                        }
                                        className="mt-2 w-full rounded-lg bg-green-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
                                      >
                                        {confirmacionVigente(guia) &&
                                        guia.clienteConfirmado?.idCliente ===
                                          candidato.idCliente
                                          ? "Cliente confirmado"
                                          : "Confirmar este cliente"}
                                      </button>
                                    )}

                                    {candidato.conflictos.length > 0 && (
                                      <ul className="list-disc space-y-1 pl-4 text-red-700">
                                        {candidato.conflictos.map(
                                          (conflicto, i) => (
                                            <li key={i}>{conflicto}</li>
                                          )
                                        )}
                                      </ul>
                                    )}

                                  </div>
                                )
                              )}

                            </div>
                          </div>
                        )}

                      {confirmacionVigente(guia) &&
                        guia.clienteConfirmado && (
                          <div className="rounded-lg border border-green-300 bg-green-50 p-3 text-green-900">
                            <p className="font-bold">
                              Cliente VIPACK confirmado
                            </p>
                            <p>{guia.clienteConfirmado.nombre}</p>
                            <p>
                              ID: {guia.clienteConfirmado.idCliente}
                            </p>
                            <p>
                              WhatsApp registrado:{" "}
                              {guia.clienteConfirmado.telefonoParcial}
                            </p>
                            <button
                              type="button"
                              disabled={ocupado}
                              onClick={() =>
                                quitarConfirmacion(guia.id)
                              }
                              className="mt-2 rounded border bg-white px-3 py-2 text-red-700"
                            >
                              Quitar confirmacion
                            </button>
                          </div>
                        )}

                      <p className="text-gray-600">
                        {confirmacionVigente(guia)
                          ? "Cliente vinculado localmente por ID."
                          : "Confirmacion del cliente pendiente."}
                        {" "}El telefono OCR no autoriza envios.
                        Cliente identificado.
                      </p>

                    </div>

                    <label className="flex items-start gap-2 rounded-lg border p-3 text-xs">
                      <input
                        type="checkbox"
                        checked={estaRevisada(guia)}
                        disabled={
                          ocupado ||
                          obtenerBloqueos(guia, guias).length > 0
                        }
                        onChange={(event) =>
                          confirmarRevision(
                            guia.id,
                            event.target.checked
                          )
                        }
                        className="mt-1"
                      />

                      <span>
                        He verificado los datos contra
                        la fotografia original.
                      </span>
                    </label>
                  </div>
                )}

                {guia.errorOCR && (
                  <p className="mt-3 rounded bg-red-50 p-2 text-xs text-red-700">
                    {guia.errorOCR}
                  </p>
                )}

                <label className="mt-3 block text-sm font-medium">
                  Tipo de servicio
                </label>

                <select
                  disabled={ocupado}
                  value={guia.servicio}
                  onChange={(event) =>
                    cambiarServicio(
                      guia.id,
                      event.target.value as Servicio
                    )
                  }
                  className="mt-1 w-full rounded-lg border bg-white p-2"
                >
                  <option value="">Seleccionar servicio</option>
                  <option value="domicilio">Domicilio</option>
                  <option value="ocurre">Ocurre</option>
                </select>

                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => eliminar(guia.id)}
                  className="mt-3 text-sm font-medium text-red-600"
                >
                  Eliminar fotografia
                </button>
                </fieldset>

                {guia.datos && confirmacionVigente(guia) && (
                  <div className="hidden">

                    <p className="hidden">Autorizacion persistente</p>

                    <details hidden className="hidden">
  <summary className="cursor-pointer text-xs text-gray-500">
    Opciones avanzadas: Consultar autorizacion anterior
  </summary>
  <div className="mt-2">
    <button
                      type="button"
                      disabled={ocupado || !entradaPersistente(guia)}
                      onClick={() => void consultarRegistroPersistente(guia)}
                      className="w-full rounded-lg bg-[#072c74] px-3 py-2 font-semibold text-white disabled:opacity-50"
                    >
                      Consultar autorizacion anterior
                    </button>
  </div>
</details>

                    {existeAlertaPersistente(guia) && (
                      <p role="alert" className="rounded-lg bg-amber-100 p-2 font-semibold text-amber-900">
                        Esta guía requiere atención de la administradora.
                        No repetir el registro.
                      </p>
                    )}

                    {consultaActual(guia)?.tipo === "sin_registro" && (
                      <p className="rounded-lg bg-white p-2 text-gray-700">
                        Pendiente de revision administrativa.
                        {existeAlertaPersistente(guia)
                          ? " Bloqueo de seguridad activo."
                          : " Puedes continuar con la revision."}
                      </p>
                    )}

                    {(() => {

                      const registro = consultaActual(guia);

                      if (!registro) return null;

                      if (
                        registro.tipo === "error" ||
                        registro.tipo === "conflicto"
                      ) {
                        return (
                          <p role="alert" className="rounded-lg bg-red-100 p-2 text-red-900">
                            {registro.mensaje}
                          </p>
                        );
                      }

                      if (registro.tipo !== "registro") return null;

                      const coinciden =
                        datosPersistentesCoinciden(guia);

                      return (
                        <div className="space-y-2 rounded-lg border bg-white p-3">

                          <p className="font-semibold text-[#072c74]">
                            Estado registrado: {registro.estado.toUpperCase()}
                          </p>

                          <p className="break-all text-gray-500">
                            ID: {registro.idNotificacion}
                          </p>

                          <p>
                            Bultos autorizados: {registro.datosRegistrados.cantidadBultos}
                          </p>

                          <p>
                            Servicio autorizado: {registro.datosRegistrados.servicio}
                          </p>

                          <p>
                            Destino autorizado: {registro.datosRegistrados.destino}
                          </p>

                          <p>
                            Intentos de envio: {registro.intentos}
                          </p>

                          <p className={
                            coinciden
                              ? "rounded bg-green-100 p-2 text-green-900"
                              : "rounded bg-red-100 p-2 text-red-900"
                          }>
                            {coinciden
                              ? "Los datos coinciden con el registro original."
                              : "Los datos no coinciden. Operacion bloqueada."}
                          </p>

                          {registro.requiereConciliacion && (
                            <p className="rounded bg-amber-100 p-2 text-amber-900">
                              Requiere conciliacion antes de continuar.
                            </p>
                          )}

                          {!coinciden && puedeCorregirCapturaLocal(guia) && (
                            <button
                              type="button"
                              disabled={ocupado}
                              onClick={() => void corregirCapturaLocal(guia)}
                              className="w-full rounded-lg bg-amber-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
                            >
                              Corregir captura local
                            </button>
                          )}

                          {!coinciden && !puedeCorregirCapturaLocal(guia) && (
                            <p className="rounded bg-amber-50 p-2 text-amber-900">
                              Discrepancia no corregible automaticamente.
                              Requiere revision independiente.
                            </p>
                          )}

                          {registro.estado === "autorizado" && (
                            <button
                              type="button"
                              disabled={ocupado || !puedeRecuperarImagen(guia)}
                              onClick={() => void recuperarFotografiaPersistente(guia)}
                              className="w-full rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
                            >
                              Verificar o recuperar fotografia
                            </button>
                          )}

                          {imagenesVerificadas[clavePersistente(guia)] ===
                            registro.idNotificacion && (
                            <p className="rounded bg-green-100 p-2 text-green-900">
                              Fotografia verificada en esta sesion.
                            </p>
                          )}

                          <p className="text-gray-500">
                            Esta consulta no autoriza ni ejecuta envios.
                          </p>

                        </div>
                      );
                    })()}

                  </div>
                )}
                {guia.datos && (
                  <div className="mt-3 space-y-2 rounded-lg border border-blue-200 p-3 text-xs">
                    <p className="font-bold text-[#072c74]">Autorizacion de WhatsApp</p>
                    {autorizaciones[guia.id]?.estado === "autorizado" ? (
                      <div role="status" className="rounded bg-green-50 p-2 text-green-800">
                        Guia preparada. WhatsApp no enviado.
                        <p className="break-all">ID: {autorizaciones[guia.id]?.estado === "autorizado" && (autorizaciones[guia.id] as Extract<ResultadoAutorizacionGuia, {estado: "autorizado"}>).idNotificacion}</p>
                      </div>
                    ) : autorizaciones[guia.id]?.estado === "incierto" ? (
                      <p role="alert" className="rounded bg-red-50 p-2 text-red-800">Registro incierto. No reintentar hasta conciliar.</p>
                    ) : (
                      <fieldset disabled={ocupado || !estaRevisada(guia) || estadoIdentidadFirmada(guia) !== "vigente"} className="space-y-2">
                        <p>Requiere guia revisada, identidad vigente y foto JPG o PNG de hasta 4 MiB.</p>



                        <details hidden className="hidden">
  <summary className="cursor-pointer text-xs text-gray-500">
    Opciones avanzadas: Preparar guia
  </summary>
  <div className="mt-2">
    <button type="button" disabled={ocupado || !puedeAutorizar(guia)} onClick={() => void registrarAutorizacion(guia)} className="w-full rounded bg-blue-700 p-2 font-semibold text-white disabled:opacity-50">Preparar guia</button>
  </div>
</details>
                      </fieldset>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        </>
      )}

      {guias.length > 0 && (
        <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
          <h3 className="font-bold text-[#072c74]">
            Guias agrupadas por cliente VIPACK
          </h3>

          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white p-3">
              <p className="text-xs">Confirmadas</p>
              <p className="text-xl font-bold text-green-700">
                {totalConfirmadas}
              </p>
            </div>

            <div className="rounded-lg bg-white p-3">
              <p className="text-xs">Clientes</p>
              <p className="text-xl font-bold text-blue-800">
                {gruposClientes.size}
              </p>
            </div>

            <div className="rounded-lg bg-white p-3">
              <p className="text-xs">Sin confirmar</p>
              <p className="text-xl font-bold text-amber-700">
                {guias.length - totalConfirmadas}
              </p>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            {Array.from(gruposClientes.entries()).map(
              ([idCliente, grupo]) => (
                <div
                  key={idCliente}
                  className="rounded-xl border bg-white p-3"
                >
                  <p className="font-bold text-[#072c74]">
                    {grupo.nombre}
                  </p>

                  <p className="text-xs text-gray-600">
                    ID: {idCliente} | WhatsApp:{" "}
                    {grupo.telefonoParcial}
                  </p>

                  <p className="mt-2 text-sm font-semibold">
                    {grupo.guias.length} fotografias
                  </p>

                  <button
                    type="button"
                    disabled={
                      ocupado ||
                      !grupoPreparado(grupo)
                    }
                    onClick={() =>
                      setNotificacionActiva(
                        notificacionActiva === idCliente
                          ? null
                          : idCliente
                      )
                    }
                    className="mt-3 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {notificacionActiva === idCliente
                      ? "Cerrar notificacion"
                      : "Vista previa de notificacion"}
                  </button>

                  {!grupoPreparado(grupo) && (
                    <p className="mt-2 text-xs text-amber-800">
                      Revisa todas las guias y confirma
                      sus datos antes de generar el mensaje.
                    </p>
                  )}

                  {notificacionActiva === idCliente &&
                    grupoPreparado(grupo) && (
                      <div className="mt-3 rounded-xl border border-green-200 bg-green-50 p-3">
                        <p className="font-bold text-green-900">
                          Vista previa WhatsApp
                        </p>

                        <p className="mt-1 text-xs text-gray-600">
                          Destino registrado:{" "}
                          {grupo.telefonoParcial}
                        </p>

                        <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-white p-3 text-sm text-gray-900">
                          {generarNotificacion(grupo)}
                        </pre>

                        <button
                          type="button"
                          disabled={ocupado}
                          onClick={() =>
                            void copiarNotificacion(
                              generarNotificacion(grupo)
                            )
                          }
                          className="mt-3 rounded-lg border bg-white px-4 py-2 text-sm font-semibold"
                        >
                          Copiar mensaje
                        </button>

                        <p className="mt-2 text-xs text-gray-600">
                          Las fotografias originales se muestran
                          debajo. Esta vista no envia mensajes
                          ni archivos.
                        </p>
                      </div>
                    )}

                  {grupo.inconsistente && (
                    <p className="mt-2 text-xs font-bold text-red-700">
                      Datos registrados inconsistentes.
                      Consulta nuevamente todas las guias del cliente.
                    </p>
                  )}

                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {grupo.guias.map((guia) => (
                      <button
                        key={guia.id}
                        type="button"
                        onClick={() => setVistaActiva(guia.vista)}
                        className="rounded-lg border p-2 text-left"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={guia.vista}
                          alt="Guia original"
                          className="h-24 w-full object-contain"
                        />
                        <p className="mt-1 break-all text-xs">
                          {guia.datos?.rastreo || "Rastreo pendiente"}
                        </p>
                        <p className="text-xs">
                          {guia.datos?.paqueteria}
                        </p>
                        <p className="text-xs">
                          {estaRevisada(guia)
                            ? "Guia revisada"
                            : "Revision pendiente"}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )
            )}
          </div>

          <p className="mt-3 text-xs text-gray-600">
            Agrupacion temporal por ID de cliente.
            No autoriza envios ni modifica el catalogo.
          </p>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-3">
        <details hidden className="hidden">
  <summary className="cursor-pointer text-xs text-gray-500">
    Opciones avanzadas: Extraer datos
  </summary>
  <div className="mt-2">
    <button
          type="button"
          disabled={ocupado || guias.length === 0}
          onClick={() => void extraerDatos()}
          className="rounded-xl bg-blue-600 px-5 py-3 text-white disabled:opacity-50"
        >
          Extraer datos
        </button>
  </div>
</details>

        <button
          type="button"
          disabled={ocupado || !lotePreparado}
          onClick={() => void exportarExcelImagenes()}
          className="rounded-xl bg-purple-700 px-5 py-3 text-white disabled:opacity-50"
        >
          Generar Excel
        </button>

        <details hidden className="hidden">
  <summary className="cursor-pointer text-xs text-gray-500">
    Opciones avanzadas: Consultar todas las guias
  </summary>
  <div className="mt-2">
    <button
                          type="button"
                          disabled={ocupado || !lotePreparado}
                          onClick={() => void consultarLotePersistente()}
                          className="w-full rounded bg-slate-700 p-2 font-semibold !text-white disabled:opacity-50"
                        >
                          Consultar todas las guias
                        </button>
  </div>
</details>

<details hidden className="hidden">
  <summary className="cursor-pointer text-xs text-gray-500">
    Opciones avanzadas: Preparar todas las guias
  </summary>
  <div className="mt-2">
    <button
  type="button"
  disabled={ocupado || !lotePreparado || !guias.some(guia => puedeAutorizar(guia))}
  onClick={() => void prepararLoteGuias()}
  className="w-full rounded bg-blue-700 p-2 font-semibold !text-white disabled:opacity-50"
>
  Preparar todas las guias
</button>
  </div>
</details>
<details hidden className="hidden">
  <summary className="cursor-pointer text-xs text-gray-500">
    Opciones avanzadas: Verificar todas las fotografias
  </summary>
  <div className="mt-2">
    <button
  type="button"
  disabled={ocupado || !lotePreparado || !guias.some(guia => puedeRecuperarImagen(guia))}
  onClick={() => void verificarLoteFotografias()}
  className="w-full rounded bg-blue-700 p-2 font-semibold !text-white disabled:opacity-50"
>
  Verificar todas las fotografias
</button>
  </div>
</details>

<button
          type="button"
          disabled={ocupado || !loteEnviable}
          onClick={() => void enviarGuiasWhatsApp()}
          className="rounded-xl bg-green-600 px-5 py-3 text-white disabled:opacity-50"
        >
          Enviar guías por WhatsApp
        </button>

{mensaje && (
    <div
        role="status"
        aria-live="polite"
        className="mt-3 w-full rounded-lg border border-blue-300 bg-blue-50 p-4 text-sm font-semibold text-blue-950"
    >
        {mensaje}
    </div>
)}
      </div>

      <p className="mt-3 text-xs text-gray-500">
        OCR local activo. Excel disponible para lotes revisados
        y vinculados. WhatsApp disponible para guias revisadas y vinculadas.
      </p>

      {vistaActiva && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vista previa de guia"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/90 p-4"
        >
          <button
            type="button"
            autoFocus
            onClick={() => setVistaActiva(null)}
            className="mb-3 rounded-lg bg-white px-5 py-2 font-semibold text-black"
          >
            Cerrar imagen
          </button>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={vistaActiva}
            alt="Fotografia original de la guia"
            className="max-h-[80vh] max-w-full object-contain"
          />
        </div>
      )}
    </section>
  );
}
