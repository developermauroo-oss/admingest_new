import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "AdminGes",
    short_name: "AdminGes",
    description: "Gestión de ventas, inventario y cuotas",
    lang: "es",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f9",
    theme_color: "#4f46e5",
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcuts: [
      { name: "Punto de venta", url: "/ventas/pos" },
      { name: "Día de venta", url: "/ventas/dia" },
    ],
  };
}
