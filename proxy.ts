
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const encoder = new TextEncoder();

function convertirHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function validarSesion(
  token: string | undefined
): Promise<boolean> {
  const secret = process.env.VIPACK_SESSION_SECRET;

  if (!token || !secret || secret.length < 32) {
    return false;
  }

  const partes = token.split(".");

  if (partes.length !== 3 || partes[0] !== "v1") {
    return false;
  }

  const [, expiresTexto, firma] = partes;

  if (
    !/^\d+$/.test(expiresTexto) ||
    !/^[a-f0-9]{64}$/.test(firma)
  ) {
    return false;
  }

  const expires = Number(expiresTexto);

  if (
    !Number.isSafeInteger(expires) ||
    expires <= Math.floor(Date.now() / 1000)
  ) {
    return false;
  }

  const payload = `v1.${expiresTexto}`;

  const clave = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign"]
  );

  const firmaCalculada = await crypto.subtle.sign(
    "HMAC",
    clave,
    encoder.encode(payload)
  );

  const firmaEsperada = convertirHex(
    new Uint8Array(firmaCalculada)
  );

  if (firmaEsperada.length !== firma.length) {
    return false;
  }

  let diferencia = 0;

  for (let i = 0; i < firmaEsperada.length; i++) {
    diferencia |=
      firmaEsperada.charCodeAt(i) ^
      firma.charCodeAt(i);
  }

  return diferencia === 0;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  // Imagen publica demostrativa para aprobacion de Twilio.
  // No contiene datos personales ni fotografias de clientes.
  if (
    path === "/vipack-guia-ejemplo.jpg" &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    return NextResponse.next();
  }

  // Confirmaciones Twilio con validacion de firma propia.
  if (
    path === "/api/guias-imagenes/confirmacion" &&
    request.method === "POST" &&
    process.env.VIPACK_GUIAS_CONFIRMACIONES_ENABLED === "true"
  ) {
    return NextResponse.next();
  }

  // Recursos estaticos OCR: no contienen datos de clientes.
  const esRecursoOCR =
    ["GET", "HEAD"].includes(request.method) &&
    (
      path === "/ocr/worker.min.js" ||
      /^\/ocr\/core\/tesseract-core-(?:(?:relaxedsimd|simd)-)?lstm\.(?:js|wasm|wasm\.js)$/.test(path) ||
      /^\/ocr\/lang\/(?:spa|eng)\.traineddata$/.test(path)
    );

  if (esRecursoOCR) {
    return NextResponse.next();
  }

  // Páginas que no requieren sesión administrativa.
  const isPublicPage =
    path === "/banner-bazares-nuevo.png" ||
    path === "/descargar-app" ||
    path === "/vipack-logo.jpg" ||
    path === "/login" ||
    path === "/registro-bazar" ||
    path === "/registro-cliente" ||
    path === "/consulta-bazares" ||
    path === "/informacion" ||
    path.startsWith("/informacion/") ||
    path.startsWith("/inventario/");

  // APIs con mecanismos de autorización propios.
  // Las rutas Hotmail verifican sesión o CRON_SECRET
  // mediante verificarAccesoHotmail().
  const isPublicApi =
    path === "/api/recolector/recolecciones" ||
    /^\/api\/recolector\/recolecciones\/[A-Za-z0-9_-]+\/estado$/.test(path) ||
    /^\/api\/recolector\/recolecciones\/[A-Za-z0-9_-]+\/notas$/.test(path) ||
    /^\/api\/recolector\/recolecciones\/[A-Za-z0-9_-]+\/evidencias$/.test(path) ||
    path === "/api/login" ||
    path === "/api/push/confirmar-recepcion" ||
    path.startsWith("/api/registro-bazar") ||
    path.startsWith("/api/registro-cliente") ||
    path.startsWith("/api/consulta-bazares") ||
    path.startsWith("/api/trackingmore/") ||
    path === "/api/cron/paquetexpress" ||
    path === "/api/hotmail/revisar" ||
    path === "/api/hotmail/registrar" ||
    path === "/api/onedrive/login" ||
    path === "/api/onedrive/callback" ||
    path.startsWith("/api/inventario/");

      // Acceso multimedia limitado a tokens firmados.
    // El endpoint realiza su propia validacion criptografica.
    if (
        process.env.VIPACK_GUIAS_MEDIA_ENABLED === "true" &&
        (request.method === "GET" || request.method === "HEAD") &&
        /^\/api\/guias-imagenes\/media\/v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(path)
    ) {
        return NextResponse.next();
    }

if (isPublicPage || isPublicApi) {
    return NextResponse.next();
  }

  // Protección administrativa para las demás rutas.
  const token = request.cookies.get("vipack-auth")?.value;

  const autorizado = await validarSesion(token);

  if (!autorizado) {
    if (path.startsWith("/api/")) {
      return NextResponse.json(
        {
          success: false,
          error: "Sesión no válida o caducada.",
        },
        { status: 401 }
      );
    }

    const response = NextResponse.redirect(
      new URL("/login", request.url)
    );

    response.cookies.delete("vipack-auth");

    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
