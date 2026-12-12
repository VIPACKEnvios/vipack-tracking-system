import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/api/guias-imagenes/media/ejemplo.jpg",
        destination: "/vipack-guia-ejemplo.jpg",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
