import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "paisarule-website/public",
  base: "/",

  plugins: [react()],

  build: {
    outDir: "dist-paisarule-web",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: "index.html",
      },
    },
  },

  assetsInclude: ["**/*.png"],
});