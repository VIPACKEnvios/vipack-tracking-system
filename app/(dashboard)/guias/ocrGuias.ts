import { extraerDatosGuia } from "./extraerDatosGuias";
import { createWorker, OEM, PSM } from "tesseract.js";

export type ResultadoOCR = {
  texto: string;
  confianza: number;
  paqueteria: "Paquetexpress" | "Castores" | "";
};

type ModoImagen = "gris" | "contraste";

async function prepararImagenOCR(
  archivo: File,
  modo: ModoImagen
): Promise<Blob> {
  const imagen = await createImageBitmap(archivo);

  try {
    const ladoMayor = Math.max(imagen.width, imagen.height);

    const escala = Math.min(
      3,
      3200 / ladoMayor
    );

    const canvas = document.createElement("canvas");

    canvas.width = Math.max(
      1,
      Math.round(imagen.width * escala)
    );

    canvas.height = Math.max(
      1,
      Math.round(imagen.height * escala)
    );

    const ctx = canvas.getContext("2d", {
      willReadFrequently: true,
    });

    if (!ctx) {
      throw new Error("No se pudo preparar la imagen.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.drawImage(
      imagen,
      0,
      0,
      canvas.width,
      canvas.height
    );

    const datos = ctx.getImageData(
      0,
      0,
      canvas.width,
      canvas.height
    );

    const pixeles = datos.data;
    const histograma = new Uint32Array(256);

    for (let i = 0; i < pixeles.length; i += 4) {
      const gris = Math.round(
        pixeles[i] * 0.299 +
        pixeles[i + 1] * 0.587 +
        pixeles[i + 2] * 0.114
      );

      pixeles[i] = gris;
      pixeles[i + 1] = gris;
      pixeles[i + 2] = gris;

      histograma[gris]++;
    }

    if (modo === "contraste") {
      const total = pixeles.length / 4;
      const limite = total * 0.02;

      let minimo = 0;
      let maximo = 255;
      let acumulado = 0;

      for (let i = 0; i < 256; i++) {
        acumulado += histograma[i];

        if (acumulado >= limite) {
          minimo = i;
          break;
        }
      }

      acumulado = 0;

      for (let i = 255; i >= 0; i--) {
        acumulado += histograma[i];

        if (acumulado >= limite) {
          maximo = i;
          break;
        }
      }

      const rango = maximo - minimo;

      if (rango > 20) {
        for (let i = 0; i < pixeles.length; i += 4) {
          const valor = Math.max(
            0,
            Math.min(
              255,
              Math.round(
                ((pixeles[i] - minimo) * 255) / rango
              )
            )
          );

          pixeles[i] = valor;
          pixeles[i + 1] = valor;
          pixeles[i + 2] = valor;
        }
      }
    }

    ctx.putImageData(datos, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("No se pudo generar la copia OCR."));
        }
      }, "image/png");
    });
  } finally {
    imagen.close();
  }
}

async function prepararRecorteEtiqueta(
  archivo: File
): Promise<Blob | null> {
  const imagen = await createImageBitmap(archivo);

  try {
    const w = imagen.width;
    const h = imagen.height;

    const detector = document.createElement("canvas");
    detector.width = w;
    detector.height = h;

    const dc = detector.getContext("2d", {
      willReadFrequently: true
    });

    if (!dc) return null;

    dc.fillStyle = "#ffffff";
    dc.fillRect(0, 0, w, h);
    dc.drawImage(imagen, 0, 0);

    const pixeles = dc.getImageData(0, 0, w, h).data;

    const izquierda = Math.floor(w * 0.03);
    const derecha = Math.ceil(w * 0.97);

    let primera = -1;
    let ultima = -1;

    for (let y = 0; y < h; y++) {
      let negros = 0;

      for (let x = izquierda; x < derecha; x++) {
        const i = (y * w + x) * 4;

        const gris =
          pixeles[i] * 0.299 +
          pixeles[i + 1] * 0.587 +
          pixeles[i + 2] * 0.114;

        if (gris < 150) negros++;
      }

      const densidad = negros / (derecha - izquierda);

      if (densidad > 0.015) {
        if (primera < 0) primera = y;
        ultima = y;
      }
    }

    if (primera < 0 || ultima <= primera) return null;

    const margen = Math.ceil(h * 0.025);

    const inicio = Math.max(0, primera - margen);
    const fin = Math.min(h, ultima + margen + 1);
    const alto = fin - inicio;

    if (
      alto >= h * 0.85 ||
      alto < h * 0.10
    ) {
      return null;
    }

    const escala = Math.min(6, 2400 / w);

    const canvas = document.createElement("canvas");

    canvas.width = Math.round(w * escala) + 40;
    canvas.height = Math.round(alto * escala) + 40;

    const ctx = canvas.getContext("2d");

    if (!ctx) return null;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.drawImage(
      imagen,
      0, inicio, w, alto,
      20, 20,
      Math.round(w * escala),
      Math.round(alto * escala)
    );

    return await new Promise<Blob | null>(
      resolve => canvas.toBlob(resolve, "image/png")
    );
  } finally {
    imagen.close();
  }
}

async function prepararRecortePrecision(
  archivo: File
): Promise<Blob> {
  const imagen = await createImageBitmap(archivo);

  try {
    const w = imagen.width;
    const h = imagen.height;

    const detector = document.createElement("canvas");
    detector.width = w;
    detector.height = Math.ceil(h * 0.16);

    const dc = detector.getContext("2d");

    if (!dc) throw new Error("Canvas no disponible");

    dc.drawImage(imagen, 0, 0);

    const pixeles = dc.getImageData(
      0, 0, detector.width, detector.height
    ).data;

    const izquierda = Math.floor(w * 0.68);
    const derecha = Math.floor(w * 0.91);
    const grupos: number[][] = [];

    for (
      let y = Math.floor(h * 0.04);
      y < Math.floor(h * 0.15);
      y++
    ) {
      let negros = 0;

      for (let x = izquierda; x < derecha; x++) {
        const i = (y * w + x) * 4;

        const gris =
          pixeles[i] * 0.299 +
          pixeles[i + 1] * 0.587 +
          pixeles[i + 2] * 0.114;

        if (gris < 100) negros++;
      }

      if (negros / (derecha - izquierda) > 0.90) {
        const ultimo = grupos[grupos.length - 1];

        if (!ultimo || y > ultimo[ultimo.length - 1] + 1) {
          grupos.push([y]);
        } else {
          ultimo.push(y);
        }
      }
    }

    const franjas = grupos.filter(g => g.length >= 4);
    const franja = franjas[franjas.length - 1];

    if (!franja) {
      throw new Error("Franja de precision no localizada");
    }

    const x = Math.floor(w * 0.65);
    const y = franja[franja.length - 1] + 1;
    const ancho = Math.floor(w * 0.92) - x;
    const alto = Math.floor(h * 0.022);

    const canvas = document.createElement("canvas");

    canvas.width = ancho * 4 + 80;
    canvas.height = alto * 4 + 80;

    const ctx = canvas.getContext("2d");

    if (!ctx) throw new Error("Canvas no disponible");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    ctx.drawImage(
      imagen,
      x, y, ancho, alto,
      40, 40, ancho * 4, alto * 4
    );

    const datos = ctx.getImageData(
      0, 0, canvas.width, canvas.height
    );

    for (let i = 0; i < datos.data.length; i += 4) {
      const gris =
        datos.data[i] * 0.299 +
        datos.data[i + 1] * 0.587 +
        datos.data[i + 2] * 0.114;

      datos.data[i] = gris;
      datos.data[i + 1] = gris;
      datos.data[i + 2] = gris;
    }

    ctx.putImageData(datos, 0, 0);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        blob => blob
          ? resolve(blob)
          : reject(new Error("Recorte no disponible")),
        "image/png"
      );
    });

  } finally {
    imagen.close();
  }
}

async function prepararRecorteRastreo(
  archivo: File,
  desplazamiento = 0,
  altura = 0.027,
  umbral = 150,
  posicionFija?: number
): Promise<Blob> {
  const imagen = await createImageBitmap(archivo);

  try {
    const detector = document.createElement("canvas");
    detector.width = imagen.width;
    detector.height = Math.ceil(imagen.height * 0.16);

    const dc = detector.getContext("2d");

    if (!dc) {
      throw new Error("Detector no disponible.");
    }

    dc.drawImage(imagen, 0, 0);

    const datos = dc.getImageData(
      0, 0, detector.width, detector.height
    ).data;

    const izquierda = Math.floor(imagen.width * 0.68);
    const derecha = Math.floor(imagen.width * 0.91);

    const filas: number[] = [];

    for (
      let fila = Math.floor(imagen.height * 0.055);
      fila < Math.floor(imagen.height * 0.12);
      fila++
    ) {
      let negros = 0;

      for (let columna = izquierda; columna < derecha; columna++) {
        const i = (fila * detector.width + columna) * 4;

        const gris =
          datos[i] * 0.299 +
          datos[i + 1] * 0.587 +
          datos[i + 2] * 0.114;

        if (gris < 100) negros++;
      }

      if (negros / (derecha - izquierda) > 0.75) {
        filas.push(fila);
      }
    }

    const grupos: number[][] = [];

    for (const fila of filas) {
      const ultimo = grupos[grupos.length - 1];

      if (!ultimo || fila - ultimo[ultimo.length - 1] > 3) {
        grupos.push([fila]);
      } else {
        ultimo.push(fila);
      }
    }

    const franjas = grupos.filter(
      (grupo) => grupo.length >= 7
    );

    const franja = franjas[franjas.length - 1];

    const x = Math.floor(imagen.width * 0.65);

    const baseY = posicionFija !== undefined
      ? Math.floor(imagen.height * posicionFija)
      : franja
        ? franja[franja.length - 1] + 1
        : Math.floor(imagen.height * 0.094);

    const y = Math.max(
      0,
      baseY + Math.round(imagen.height * desplazamiento)
    );

    const ancho = Math.ceil(imagen.width * 0.31);
    const alto = Math.ceil(imagen.height * altura);

    console.info("[VIPACK OCR ADAPTATIVO]", {
      franjaDetectada: Boolean(franja),
      posicionY: y,
      anchoOriginal: imagen.width,
      altoOriginal: imagen.height,
    });

    const canvas = document.createElement("canvas");
    canvas.width = ancho * 4 + 80;
    canvas.height = alto * 4 + 80;

    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new Error("Canvas no disponible.");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;

    ctx.drawImage(
      imagen,
      x, y, ancho, alto,
      40, 40, ancho * 4, alto * 4
    );

    const pixeles = ctx.getImageData(
      0, 0, canvas.width, canvas.height
    );

    for (let i = 0; i < pixeles.data.length; i += 4) {
      const gris =
        pixeles.data[i] * 0.299 +
        pixeles.data[i + 1] * 0.587 +
        pixeles.data[i + 2] * 0.114;

      const valor = gris < umbral ? 0 : 255;

      pixeles.data[i] = valor;
      pixeles.data[i + 1] = valor;
      pixeles.data[i + 2] = valor;
    }

    ctx.putImageData(pixeles, 0, 0);

    console.info("[VIPACK OCR RECORTE]", {
      anchoOriginal: imagen.width,
      altoOriginal: imagen.height,
      anchoRecorte: canvas.width,
      altoRecorte: canvas.height,
    });

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Recorte no disponible."));
      }, "image/png");
    });
  } finally {
    imagen.close();
  }
}

async function leerCodigosPaquetexpress(
  archivo: File
): Promise<string[]> {
  const { BrowserMultiFormatReader } = await import("@zxing/browser");
  const lector = new BrowserMultiFormatReader();
  const imagen = await createImageBitmap(archivo);
  const resultados = new Set<string>();

  try {
    const zonas = [
      { x: 0, y: 0.14, w: 0.53, h: 0.11, giro: false },
      { x: 0.81, y: 0.53, w: 0.16, h: 0.38, giro: true },
    ];

    for (const zona of zonas) {
      const x = Math.floor(imagen.width * zona.x);
      const y = Math.floor(imagen.height * zona.y);
      const w = Math.ceil(imagen.width * zona.w);
      const h = Math.ceil(imagen.height * zona.h);

      for (const escala of [1, 2, 3]) {
        const canvas = document.createElement("canvas");

        canvas.width = (zona.giro ? h : w) * escala + 80;
        canvas.height = (zona.giro ? w : h) * escala + 80;

        const ctx = canvas.getContext("2d");

        if (!ctx) continue;

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.translate(40, 40);

        if (zona.giro) {
          ctx.translate(h * escala, 0);
          ctx.rotate(Math.PI / 2);
        }

        ctx.imageSmoothingEnabled = false;

        ctx.drawImage(
          imagen,
          x, y, w, h,
          0, 0, w * escala, h * escala
        );

        try {
          const resultado = lector.decodeFromCanvas(canvas);
          const codigo = resultado.getText().trim();

          if (codigo) {
            resultados.add(codigo);

            console.info("[VIPACK OCR BARCODE]", {
              zona: zona.giro ? "vertical" : "horizontal",
              codigo,
              formato: resultado.getBarcodeFormat(),
              escala,
            });

            break;
          }
        } catch {
          // Continuar con la siguiente escala.
        }
      }
    }

    return [...resultados];
  } finally {
    imagen.close();
  }
}

function puntuarLecturaCastores(
  texto: string,
  confianza: number
): number {
  const datos = extraerDatosGuia(texto, "Castores");

  let puntos = confianza * 0.20;

  if (datos.rastreo) puntos += 35;
  if (datos.destinatario) puntos += 30;
  if (datos.cantidadCajas !== null) puntos += 20;
  if (datos.ciudad) puntos += 15;
  if (datos.estado) puntos += 10;
  if (datos.codigoPostal) puntos += 10;
  if (datos.fechaEnvio) puntos += 10;

  return puntos;
}

export async function crearMotorOCR(
  progreso: (porcentaje: number, estado: string) => void
) {
  const origen = window.location.origin;

  let etapa = "Inicializando OCR";

  const worker = await createWorker(
    ["spa", "eng"],
    OEM.LSTM_ONLY,
    {
      workerPath: `${origen}/ocr/worker.min.js`,
      corePath: `${origen}/ocr/core`,
      langPath: `${origen}/ocr/lang`,
      gzip: false,
      cacheMethod: "none",
      workerBlobURL: false,
      logger: (mensaje) => {
        progreso(
          Math.round((mensaje.progress ?? 0) * 100),
          `${etapa} - ${mensaje.status}`
        );
      },
    }
  );

  return {
    async recognize(archivo: File) {
      etapa = "Lectura 1/3 - Imagen original";

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
        preserve_interword_spaces: "1",
      });

      const original = await worker.recognize(archivo);

      let mejor = original;

      etapa = "Lectura 2/3 - Imagen ampliada";

      const gris = await prepararImagenOCR(
        archivo,
        "gris"
      );

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.AUTO,
      });

      const ampliada = await worker.recognize(gris);

      if (
        ampliada.data.text.trim() &&
        ampliada.data.confidence > mejor.data.confidence
      ) {
        mejor = ampliada;
      }

      etapa = "Lectura 3/3 - Contraste optimizado";

      const contraste = await prepararImagenOCR(
        archivo,
        "contraste"
      );

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      });

      const optimizada = await worker.recognize(
        contraste
      );

      if (
        optimizada.data.text.trim() &&
        optimizada.data.confidence > mejor.data.confidence
      ) {
        mejor = optimizada;
      }

      const opcionesCastores = [
        original,
        ampliada,
        optimizada,
      ];

      const detectadoCastores = opcionesCastores.some(
        lectura =>
          detectarPaqueteria(lectura.data.text) === "Castores"
      );

      const detectadoPaquetexpress = opcionesCastores.some(
        lectura =>
          detectarPaqueteria(lectura.data.text) === "Paquetexpress"
      );

      if (!detectadoPaquetexpress) {
        try {
          etapa = "Lectura adicional - Etiqueta ampliada";

          const recorte = await prepararRecorteEtiqueta(archivo);

          if (recorte) {
            for (const modo of [
              PSM.AUTO,
              PSM.SINGLE_BLOCK,
              PSM.SPARSE_TEXT,
            ]) {
              await worker.setParameters({
                tessedit_pageseg_mode: modo,
                tessedit_char_whitelist: "",
              });

              const lectura = await worker.recognize(recorte);

              opcionesCastores.push(lectura);
            }
          }

          const esCastores =
            detectadoCastores ||
            opcionesCastores.some(
              lectura =>
                detectarPaqueteria(lectura.data.text) === "Castores"
            );

          if (esCastores) {
            const candidatas = opcionesCastores.filter(
              lectura =>
                detectarPaqueteria(lectura.data.text) === "Castores"
            );

            candidatas.sort(
              (a, b) =>
                puntuarLecturaCastores(
                  b.data.text,
                  b.data.confidence
                ) -
                puntuarLecturaCastores(
                  a.data.text,
                  a.data.confidence
                )
            );

            if (candidatas.length > 0) {
              mejor = candidatas[0];
            }
          }
        } catch {
          console.warn(
            "[VIPACK OCR] Lectura adicional no disponible."
          );
        } finally {
          await worker.setParameters({
            tessedit_pageseg_mode: PSM.AUTO,
            tessedit_char_whitelist: "",
          });
        }
      }

      const lecturas = [
        original.data.text,
        ampliada.data.text,
        optimizada.data.text,
      ];

      if (
        detectarPaqueteria(mejor.data.text) === "Paquetexpress"
      ) {
        const candidatos = new Set<string>();

        try {
          const codigos = await leerCodigosPaquetexpress(archivo);

          console.info("[VIPACK OCR BARCODE RESULTADO]", {
            cantidad: codigos.length,
            codigos,
          });
        } catch {
          console.warn("[VIPACK OCR BARCODE] Lectura no disponible.");
        }

        for (const texto of lecturas) {
          for (const m of texto.toUpperCase().matchAll(
            /\bRASTREO\s*:?\s*(\d{12})\b/g
          )) {
            candidatos.add(m[1]);
          }
        }

        if (candidatos.size === 0) {
          etapa = "Lectura especializada de rastreo";

          try {
            const recorte = await prepararRecorteRastreo(archivo);

            await worker.setParameters({
              tessedit_pageseg_mode: PSM.SINGLE_WORD,
              tessedit_char_whitelist: "0123456789",
            });

            const resultadoRastreo = await worker.recognize(recorte);

            console.info("[VIPACK OCR RASTREO]", {
              confianza: resultadoRastreo.data.confidence,
              digitos: resultadoRastreo.data.text.replace(/\D/g, "").length,
              lecturaValida: /^\d{12}$/.test(
                resultadoRastreo.data.text.replace(/\s+/g, "")
              ),
            });
            const numero = resultadoRastreo.data.text
              .replace(/\s+/g, "");

            if (
              /^\d{12}$/.test(numero) &&
              resultadoRastreo.data.confidence >= 80
            ) {
              candidatos.add(numero);
            }
          } catch {
            console.warn("[VIPACK OCR] Recorte no disponible.");
          } finally {
            await worker.setParameters({
              tessedit_char_whitelist: "",
              tessedit_pageseg_mode: PSM.AUTO,
            });
          }
        }

        if (candidatos.size === 0) {
          etapa = "Recuperacion automatica de rastreo";

          const variantes = [
            { d: -0.004, h: 0.030, u: 150, p: undefined },
            { d: 0.004, h: 0.030, u: 170, p: undefined },
            { d: 0, h: 0.032, u: 130, p: 0.090 },
            { d: 0, h: 0.032, u: 170, p: 0.100 },
            { d: 0, h: 0.032, u: 150, p: 0.110 },
            { d: 0, h: 0.032, u: 170, p: 0.085 },
          ];

          const coincidencias = new Map<string, number>();

          try {
            for (const variante of variantes) {
              const recorte = await prepararRecorteRastreo(
                archivo,
                variante.d,
                variante.h,
                variante.u,
                variante.p
              );

              for (const modo of [
                PSM.SINGLE_WORD,
                PSM.SINGLE_LINE,
              ]) {
                await worker.setParameters({
                  tessedit_pageseg_mode: modo,
                  tessedit_char_whitelist: "0123456789",
                });

                const lectura = await worker.recognize(recorte);
                const numero = lectura.data.text.replace(/\s+/g, "");

                if (
                  /^\d{12}$/.test(numero) &&
                  lectura.data.confidence >= 80
                ) {
                  coincidencias.set(
                    numero,
                    (coincidencias.get(numero) ?? 0) + 1
                  );
                }
              }
            }

            if (coincidencias.size === 1) {
              const [numero, repeticiones] =
                [...coincidencias.entries()][0];

              if (repeticiones >= 2) {
                candidatos.add(numero);
              }
            }

            console.info("[VIPACK OCR RECUPERACION]", {
              candidatos: coincidencias.size,
              recuperado: Number(candidatos.size) === 1,
              repeticiones: [...coincidencias.values()],
            });
          } catch {
            console.warn("[VIPACK OCR] Recuperacion incompleta.");
          } finally {
            await worker.setParameters({
              tessedit_char_whitelist: "",
              tessedit_pageseg_mode: PSM.AUTO,
            });
          }
        }

        if (candidatos.size === 0) {
          try {
            const recorte = await prepararRecortePrecision(archivo);

            await worker.setParameters({
              tessedit_pageseg_mode: PSM.SINGLE_LINE,
              tessedit_char_whitelist: "0123456789",
            });

            const lectura = await worker.recognize(recorte);
            const numero = lectura.data.text.replace(/\s+/g, "");

            if (
              /^\d{12}$/.test(numero) &&
              lectura.data.confidence >= 80
            ) {
              candidatos.add(numero);
            }

            console.info("[VIPACK OCR PRECISION]", {
              confianza: lectura.data.confidence,
              digitos: numero.length,
              recuperado: Number(candidatos.size) === 1,
            });

          } catch {
            console.warn("[VIPACK OCR] Precision no disponible.");
          } finally {
            await worker.setParameters({
              tessedit_char_whitelist: "",
              tessedit_pageseg_mode: PSM.AUTO,
            });
          }
        }

        if (candidatos.size === 1) {
          const rastreo = [...candidatos][0];

          mejor.data.text =
            `RASTREO: ${rastreo}\n` + mejor.data.text;
        } else if (candidatos.size > 1) {
          mejor.data.text = mejor.data.text.replace(
            /\bRASTREO\s*:?\s*\d{12}\b/gi,
            "RASTREO PENDIENTE DE REVISION"
          );
        }
      }

      console.info("[VIPACK OCR]", {
        original: original.data.confidence,
        ampliada: ampliada.data.confidence,
        optimizada: optimizada.data.confidence,
        seleccionada: mejor.data.confidence,
      });

      progreso(100, "Reconocimiento finalizado");

      return mejor;
    },

    async terminate() {
      await worker.terminate();
    },
  };
}

export function detectarPaqueteria(
  texto: string
): ResultadoOCR["paqueteria"] {
  const normalizado = texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();

  const compacto = normalizado.replace(/[^A-Z0-9]/g, "");

  const paquetexpress =
    compacto.includes("PAQUETEXPRESS");

  const castores =
    compacto.includes("CASTORES");

  if (paquetexpress && !castores) {
    return "Paquetexpress";
  }

  if (castores && !paquetexpress) {
    return "Castores";
  }

  return "";
}