import Link from "next/link";
import GuiasPorImagen from "../guias/GuiasPorImagen";

export default function GuiasPorFotoPage() {
  return (
    <main className="min-h-screen bg-gray-100 p-4 md:p-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="rounded-2xl bg-white p-6 shadow">
          <Link
            href="/guias"
            className="font-semibold text-blue-700"
          >
            Volver a Guías
          </Link>
          <h1 className="mt-4 text-3xl font-bold text-blue-950">
            VIPACK | Guías por fotografía
          </h1>
          <p className="mt-2 text-gray-600">
            Digitalización y envío de guías mediante fotografías.
          </p>
        </div>
        <GuiasPorImagen />
      </div>
    </main>
  );
}
