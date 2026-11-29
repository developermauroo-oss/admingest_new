import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: {
    "/api/ventas/jornada/liquidacion": ["./src/features/ventas/server/liquidacion-plantilla.pdf"],
  },
};

export default nextConfig;
