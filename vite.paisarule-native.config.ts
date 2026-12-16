import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  define: {
    "import.meta.env.VITE_PAISARULE_WEB_ONLY":
      JSON.stringify("1"),
  },

  base: "./",

  publicDir: "paisarule-website/public",

  plugins: [react()],

  build: {
    outDir: "dist-paisarule-native",
    emptyOutDir: true,
    manifest: true,

    rollupOptions: {
      input: {
        main: "index.paisarule-web.html",
      },
    },
  },

  assetsInclude: ["**/*.png"],
});