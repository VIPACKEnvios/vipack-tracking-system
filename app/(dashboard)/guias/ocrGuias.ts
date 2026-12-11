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