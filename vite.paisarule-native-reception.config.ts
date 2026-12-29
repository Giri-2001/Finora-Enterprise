import { nativeLoanCloudAuthority } from "./vite.paisarule-native-loan-cloud.T4R10C1";
import { nativeLoanRendererBridge } from "./vite.paisarule-native-loan.T4R6C2";
import { defineConfig } from "vite";
import type { Plugin } from "vite";

import baseConfig from
  "./vite.paisarule-native-live.config";

function nativeReceptionTransport(): Plugin {

  let transformed = 0;

  return {

    name: "paisarule-native-reception-r44",
    enforce: "pre",

    buildStart() {
      transformed = 0;
    },

    transform(code, id) {

      const file = id.split("?")[0]
        .replace(/\\/g, "/");

      if (!file.endsWith(
        "/app/renderer/v2/pages/auth/PaisaruleCloudReception.D521.tsx"
      )) {
        return null;
      }

      const originGuard =
        /window\.location\.origin\s*!==\s*"https:\/\/paisarule\.com"/g;

      const requestPattern =
        /const response\s*=\s*await fetch\(path,\s*\{\s*method:\s*operation==="validate"\s*\?"GET"\s*:"POST",\s*headers:\s*\{\s*Accept:"application\/json",\s*"X-Paisarule-Session-Binding":session\.binding\s*\},\s*credentials:"same-origin",\s*cache:"no-store",\s*redirect:"error",\s*referrerPolicy:"no-referrer",\s*signal\s*\}\);/g;

      const guards =
        code.match(originGuard) || [];

      const requests =
        code.match(requestPattern) || [];

      if (
        guards.length !== 3 ||
        requests.length !== 1
      ) {
        this.error(
          "Unexpected Reception contract: guards=" +
          guards.length +
          " requests=" +
          requests.length
        );
      }

      const patched = code
        .replace(
          originGuard,
          "!nativeReceptionAvailable()"
        )
        .replace(
          requestPattern,
          "const response = await nativeReceptionRequest(operation, signal);"
        );

      const inboxAnchor =
        'const response = await fetch("/owner/notifications/customer", {';

      if (patched.split(inboxAnchor).length !== 2) {
        this.error("Unexpected native notification request contract");
      }

      const connected = patched.replace(
        inboxAnchor,
        'const response = await nativeLoanRendererFetch("https://paisarule.com/owner/notifications/customer", {'
      );

      transformed++;

      return {
        code: `
import {
  nativeReceptionAvailable,
  nativeReceptionRequest
} from "/paisarule-native/renderer/nativeReceptionTransport.ts";
import {
  nativeLoanRendererFetch
} from "/app/renderer/v2/storage/adapters/paisaruleNativeLoanRenderer.T4R6C";
` + connected,

        map: null
      };
    },

    generateBundle() {

      if (transformed !== 1) {
        this.error(
          "Expected exactly one Reception transform"
        );
      }

      console.log(
        "NATIVE_RECEPTION_TRANSFORM=PASS"
      );
    }
  };
}

export default defineConfig({

  ...baseConfig,

  plugins: [
    nativeReceptionTransport(),
    nativeLoanCloudAuthority(),
    nativeLoanRendererBridge(),
    ...(baseConfig.plugins || [])
  ]
});