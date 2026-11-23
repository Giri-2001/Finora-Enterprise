import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(process.cwd(), "paisarule-website"),
  base: "/",
  publicDir: false,

  plugins: [react()],

  assetsInclude: ["**/*.png"],

  build: {
    outDir: resolve(process.cwd(), "dist-paisarule-launch"),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(process.cwd(), "paisarule-website/index.html"),
    },
  },
});