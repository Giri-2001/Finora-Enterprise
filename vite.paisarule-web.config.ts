import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  define: {
    "import.meta.env.VITE_PAISARULE_WEB_ONLY": JSON.stringify("1"),
  },
  publicDir: "paisarule-website/public",
  base: "/",

  plugins: [react()],

  build: {
    outDir: "dist-paisarule-web",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: "index.paisarule-web.html",
      },
    },
  },

  assetsInclude: ["**/*.png"],
});