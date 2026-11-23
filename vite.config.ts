import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",

  plugins: [
    react(),

    // PAISARULE D49: local development only.
    // Production HTML and CSP are never modified.
    {
      name: "paisarule-local-admin-dev-csp",
      apply: "serve" as const,

      transformIndexHtml(html, context) {
        const page = context.path.split("?")[0];

        if (page !== "/control-center.html") {
          return html;
        }

        const rule = /connect-src\s+'self'(?=\s|;|")/i;

        if (!rule.test(html)) {
          return html;
        }

        return html.replace(
          rule,
          "connect-src 'self' http://127.0.0.1:43187"
        );
      },
    },
  ],

  // Development-only same-origin bridge for authoritative server time.
  // Never mock, cache, or bypass the Railway time response.
  server: {
    proxy: {
      "/finora-dev-server-time": {
        target: "https://api.finoraenterprise.com",
        changeOrigin: true,
        secure: true,
        rewrite: () => "/time",
      },
    },
  },

  // P1-686L: Explicit static asset recognition.
  // PNG imports must resolve to asset URLs, not executable JS.
  assetsInclude: ["**/*.png"],

  build: {
    rollupOptions: {
      input: {
        main:
          "index.html",

        controlCenter:
          "control-center.html",

        recipientTrustMaintenance:
          "recipient-trust-maintenance.html",

        recipientTrustRecovery:
          "recipient-trust-recovery.html",
      },
    },
  },
});
