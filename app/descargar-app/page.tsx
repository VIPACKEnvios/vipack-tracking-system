import type { Metadata } from "next";
import Image from "next/image";

const APK_URL =
  "https://hmhpcgqcmroibyhuanhj.supabase.co/storage/v1/object/public/vipack-app/android/2.0/VIPACK-Recolecciones-2.0.apk?download=VIPACK-Recolecciones-2.0.apk";

const SHA256 =
  "454DD5907245782E957C5C5E871E526FE69D1E4D1F8D1E0FDD6999F2C15E141E";

export const metadata: Metadata = {
  title: "Descargar VIPACK Recolecciones",
  description:
    "Aplicaci\u00f3n oficial de VIPACK para personal autorizado de recolecciones.",
  robots: {
    index: false,
    follow: false,
  },
};

const funciones = [
  {
    icono: "\uD83D\uDCCD",
    titulo: "Mis rutas",
    descripcion: "Consulta tus recolecciones asignadas.",
  },
  {
    icono: "\uD83D\uDCF7",
    titulo: "Evidencias",
    descripcion: "Registra fotograf\u00edas de tus recolecciones.",
  },
  {
    icono: "\uD83D\uDCF1",
    titulo: "Modo offline",
    descripcion: "Trabaja sin internet con autorizaci\u00f3n vigente.",
  },
  {
    icono: "\uD83D\uDD04",
    titulo: "Sincronizaci\u00f3n",
    descripcion: "Actualiza tus operaciones al recuperar la conexi\u00f3n.",
  },
];

const pasos = [
  {
    titulo: "Descarga la aplicaci\u00f3n",
    descripcion:
      "Presiona el bot\u00f3n de descarga desde tu celular Android.",
  },
  {
    titulo: "Instala el APK",
    descripcion:
      "Abre el archivo descargado. Si Android lo solicita, permite temporalmente la instalaci\u00f3n desde tu navegador. No desactives Play Protect.",
  },
  {
    titulo: "Registra tu cuenta",
    descripcion:
      "Abre VIPACK Recolecciones y registra tus datos personales.",
  },
  {
    titulo: "Espera tu autorizaci\u00f3n",
    descripcion:
      "La administraci\u00f3n de VIPACK revisar\u00e1 tu solicitud antes de habilitar tu acceso.",
  },
  {
    titulo: "Comienza tu ruta",
    descripcion:
      "Cuando tu cuenta sea autorizada, inicia sesi\u00f3n y consulta tus recolecciones.",
  },
];

export default function DescargarAppPage() {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <section className="relative overflow-hidden bg-[#071b3f] text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-cyan-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-32 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl"
        />

        <div className="relative mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-12">
          <header className="flex items-center justify-between gap-3">
            <span className="text-lg font-bold tracking-widest">
              VIPACK
            </span>
            <span className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-xs font-medium text-cyan-200">
              APP OFICIAL
            </span>
          </header>

          <div className="grid items-center gap-10 py-12 md:grid-cols-2 md:py-20">
            <div className="text-center md:text-left">
              <div className="mx-auto mb-6 flex h-28 w-28 items-center justify-center overflow-hidden rounded-3xl bg-white p-3 shadow-xl md:mx-0">
                <Image
                  src="/vipack-logo.jpg"
                  alt="Logo oficial VIPACK"
                  width={100}
                  height={100}
                  className="h-full w-full object-contain"
                  priority
                  unoptimized
                />
              </div>

              <p className="mb-3 text-sm font-semibold tracking-widest text-cyan-300">
                VIPACK RECOLECCIONES 2.0
              </p>

              <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl">
                Tu operaci&oacute;n log&iacute;stica,
                <span className="block text-cyan-300">
                  siempre contigo.
                </span>
              </h1>

              <p className="mt-5 text-base leading-relaxed text-slate-300">
                Administra tus rutas, recolecciones y evidencias
                desde una sola aplicaci&oacute;n.
              </p>

              <a
                href={APK_URL}
                className="mt-8 inline-flex w-full items-center justify-center gap-3 rounded-2xl bg-cyan-400 px-6 py-4 text-lg font-bold text-[#071b3f] shadow-lg transition hover:bg-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:w-auto"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-6 w-6"
                >
                  <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
                </svg>
                Descargar para Android
              </a>

              <p className="mt-4 text-sm text-slate-300">
                Versi&oacute;n 2.0 &middot; 28.06 MiB &middot; Android 7+
              </p>

              <p className="mt-3 text-sm font-medium text-emerald-300">
                &#10003; APK oficial con firma digital verificada
              </p>
            </div>

            <div className="mx-auto w-full max-w-xs">
              <div className="rounded-[2.5rem] border border-slate-500 bg-slate-950 p-3 shadow-2xl">
                <div className="overflow-hidden rounded-[2rem] bg-white">
                  <div className="bg-[#071b3f] px-5 pb-7 pt-5 text-center">
                    <div className="mx-auto mb-5 h-1.5 w-16 rounded-full bg-slate-500" />
                    <p className="text-2xl font-black text-white">
                      VIPACK
                    </p>
                    <p className="text-xs tracking-widest text-cyan-300">
                      RECOLECCIONES
                    </p>
                  </div>

                  <div className="space-y-3 bg-slate-100 p-4">
                    <div className="rounded-xl bg-white p-4 shadow-sm">
                      <p className="text-xs text-slate-500">
                        Mi ruta de hoy
                      </p>
                      <p className="mt-2 text-3xl font-bold text-[#071b3f]">
                        05
                      </p>
                      <p className="text-sm text-cyan-700">
                        Recolecciones asignadas
                      </p>
                    </div>

                    {["Mis recolecciones", "Evidencias", "Sincronizar"].map(
                      (item, index) => (
                        <div
                          key={item}
                          className="flex items-center gap-3 rounded-xl bg-white p-4 shadow-sm"
                        >
                          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-100 text-sm font-bold text-cyan-800">
                            {index + 1}
                          </span>
                          <span className="text-sm font-semibold text-slate-800">
                            {item}
                          </span>
                        </div>
                      )
                    )}

                    <div className="rounded-xl bg-emerald-50 p-3 text-center text-xs font-medium text-emerald-700">
                      Sistema de recolecciones VIPACK
                    </div>
                  </div>

                  <div className="bg-white p-4">
                    <div className="mx-auto h-1 w-20 rounded-full bg-slate-300" />
                  </div>
                </div>
              </div>

              <p className="mt-4 text-center text-xs text-slate-400">
                Vista ilustrativa de la aplicaci&oacute;n
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-12 sm:px-8">
        <h2 className="text-center text-2xl font-bold text-[#071b3f] sm:text-3xl">
          Todo lo que necesitas para tu ruta
        </h2>

        <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
          {funciones.map((funcion) => (
            <article
              key={funcion.titulo}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
            >
              <span aria-hidden="true" className="text-3xl">
                {funcion.icono}
              </span>
              <h3 className="mt-4 font-bold text-[#071b3f]">
                {funcion.titulo}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {funcion.descripcion}
              </p>
            </article>
          ))}
        </div>

        <div className="mt-12 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
          <h2 className="text-2xl font-bold text-[#071b3f]">
            &iquest;C&oacute;mo comenzar?
          </h2>

          <ol className="mt-7 space-y-6">
            {pasos.map((paso, index) => (
              <li key={paso.titulo} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-100 font-bold text-cyan-800">
                  {index + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-[#071b3f]">
                    {paso.titulo}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    {paso.descripcion}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </div>

        <aside className="mt-6 rounded-2xl border border-orange-200 bg-orange-50 p-5">
          <h2 className="font-bold text-orange-900">
            Acceso exclusivo para personal autorizado
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-orange-900">
            Descargar la aplicaci&oacute;n no habilita el acceso
            a las recolecciones. Tu cuenta debe ser aprobada
            por la administraci&oacute;n de VIPACK.
          </p>
        </aside>

        <details className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          <summary className="cursor-pointer font-semibold text-[#071b3f]">
            Informaci&oacute;n t&eacute;cnica y seguridad
          </summary>
          <dl className="mt-4 space-y-3 text-sm text-slate-600">
            <div>
              <dt className="font-semibold">Versi&oacute;n</dt>
              <dd>2.0</dd>
            </div>
            <div>
              <dt className="font-semibold">Sistema requerido</dt>
              <dd>Android 7.0 o superior</dd>
            </div>
            <div>
              <dt className="font-semibold">Tama&ntilde;o</dt>
              <dd>29,419,385 bytes</dd>
            </div>
            <div>
              <dt className="font-semibold">SHA256 del APK</dt>
              <dd className="mt-1 break-all font-mono text-xs">
                {SHA256}
              </dd>
            </div>
          </dl>
        </details>

        <div className="mt-8 text-center">
          <a
            href={APK_URL}
            className="inline-flex w-full justify-center rounded-2xl bg-[#071b3f] px-8 py-4 font-bold text-white transition hover:bg-slate-800 sm:w-auto"
          >
            Descargar VIPACK Recolecciones
          </a>

          <p className="mt-5 text-sm text-slate-600">
            &iquest;Necesitas ayuda? Contacta a la administraci&oacute;n de VIPACK.
          </p>
        </div>
      </section>

      <footer className="bg-[#071b3f] px-5 py-8 text-center">
        <p className="font-bold tracking-widest text-white">
          VIPACK ENV&Iacute;OS
        </p>
        <p className="mt-2 text-sm text-slate-300">
          Aplicaci&oacute;n para personal autorizado
        </p>
        <p className="mt-4 text-xs text-slate-400">
          &copy; {new Date().getFullYear()} VIPACK
        </p>
      </footer>
    </main>
  );
}