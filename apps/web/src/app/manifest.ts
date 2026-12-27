import { tokens } from "@alita/tokens";
import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ALITA",
    short_name: "ALITA",
    description: "Your personal chief of staff.",
    start_url: "/today",
    display: "standalone",
    background_color: tokens.color.dark.bg,
    theme_color: tokens.color.dark.bg,
    icons: [
      { src: "/icons/pwa-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/pwa-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/pwa-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
