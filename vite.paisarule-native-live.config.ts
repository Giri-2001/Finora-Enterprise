import { defineConfig } from "vite";
import type { Plugin } from "vite";

import baseConfig from
  "./vite.paisarule-native-connected.config";

function nativeHealthTransport(): Plugin {

  let matches = 0;

  return {

    name: "paisarule-native-health-r39",
    enforce: "pre",

    buildStart() {
      matches = 0;
    },

    transform(code, id) {

      const file = id.split("?")[0]
        .replace(/\\/g, "/");

      if (!file.endsWith(
        "/app/renderer/v2/pages/auth/PaisaruleCloudLogin.tsx"
      )) {
        return null;
      }

      const pattern =
        /const response = await fetch\(\s*"https:\/\/api\.paisarule\.com\/db-health",\s*\{\s*method:\s*"GET",\s*signal:\s*controller\.signal,\s*cache:\s*"no-store",\s*headers:\s*\{\s*Accept:\s*"application\/json",?\s*\},?\s*\}\s*\);/g;

      const found = code.match(pattern) || [];

      if (found.length !== 1) {
        this.error("Unexpected health request contract");
      }

      matches++;

      const replacement = `
        const response =
          await readNativeCloudHealth(controller.signal);
      `;

      const adapter = `
async function readNativeCloudHealth(
  signal: AbortSignal
): Promise<{
  ok: boolean;
  json: () => Promise<unknown>;
}> {

  if (
    signal.aborted ||
    !(
        (
          window.location.protocol === "paisarule-app:" &&
          window.location.hostname === "app"
        ) ||
        (
          window.location.protocol === "https:" &&
          window.location.hostname === "localhost" &&
          window.location.origin === "https://localhost"
        )
      ) ||
      window.location.port !== "" ||
      window.top !== window ||
      !window.isSecureContext
  ) {
    throw Error("NATIVE_HEALTH_UNAVAILABLE");
  }

  const bridge = (
    window as unknown as {
      paisaruleNativeHealth?: {
        check: () => Promise<unknown>;
      };
    }
  ).paisaruleNativeHealth;

  if (!bridge || typeof bridge.check !== "function") {
    throw Error("NATIVE_HEALTH_UNAVAILABLE");
  }

  const result = await bridge.check();

  if (
    signal.aborted ||
    !result ||
    typeof result !== "object"
  ) {
    throw Error("NATIVE_HEALTH_UNAVAILABLE");
  }

  const data = result as Record<string, unknown>;

  const healthy =
    data.httpStatus === 200 &&
    data.success === true &&
    data.brand === "PAISARULE" &&
    data.service === "paisarule-cloud-api" &&
    data.database === "CONNECTED" &&
    data.status === "READY";

  return {
    ok: healthy,
    json: async () => ({
      success: healthy,
      brand: data.brand,
      service: data.service,
      database: data.database,
      status: data.status
    })
  };
}
`;

      return {
        code: code.replace(pattern, replacement)
          + "\n" + adapter,
        map: null
      };
    },

    generateBundle() {

      if (matches !== 1) {
        this.error("Native health transform missing");
      }

      console.log("NATIVE_HEALTH_TRANSFORM=PASS");
    }
  };
}

export default defineConfig({
  ...baseConfig,

  plugins: [
    nativeHealthTransport(),
    ...(baseConfig.plugins || [])
  ]
});