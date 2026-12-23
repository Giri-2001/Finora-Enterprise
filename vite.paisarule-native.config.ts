import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  define: {
    "import.meta.env.VITE_PAISARULE_WEB_ONLY":
      JSON.stringify("1"),
  },

  base: "./",

  publicDir: "paisarule-website/public",

  plugins: [
{
  name: "paisarule-native-release-entry",
  apply: "build" as const,
  enforce: "post" as const,
  generateBundle(
    _options: unknown,
    bundle: import("rollup").OutputBundle
  ) {
    const original = bundle["index.paisarule-web.html"];

    if (!original || original.type !== "asset") {
      this.error("PAISARULE_NATIVE_RELEASE_HTML_MISSING");
      return;
    }

    const existing = bundle["index.html"];

    if (existing) {
      if (
        existing.type !== "asset" ||
        existing.source !== original.source
      ) {
        this.error("PAISARULE_NATIVE_RELEASE_HTML_CONFLICT");
      }
      return;
    }

    this.emitFile({
      type: "asset",
      fileName: "index.html",
      source: original.source
    });
  }
},
react()],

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