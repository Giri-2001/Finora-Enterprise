import { defineConfig } from "vite";
import type { Plugin } from "vite";

import baseConfig from "./vite.paisarule-native.config";

function nativeAuthTransport(): Plugin {

  let authMatches = 0;
  let entryMatches = 0;

  return {

    name: "paisarule-native-auth-transport-r36",

    enforce: "pre",

    buildStart() {

      authMatches = 0;
      entryMatches = 0;
    },

    transform(code, id) {

      const file = id.split("?")[0]
        .replace(/\\/g, "/");

      if (
        file.endsWith(
          "/app/renderer/v2/pages/auth/paisaruleOwnerAuthClient.D521.ts"
        )
      ) {

        const marker =
          'const ORIGIN = "https://paisarule.com";';

        if (code.split(marker).length !== 2) {
          this.error("Unexpected auth contract");
        }

        authMatches++;

        const types = code.split(marker)[0];

        return {
          code: types + `
export {
  loginCloudOwner,
  recoverCloudOwner,
  nativeAuthAvailable
} from "/paisarule-native/renderer/nativeOwnerAuthAdapter.ts";
`,
          map: null
        };
      }

      if (
        file.endsWith(
          "/app/renderer/v2/pages/auth/PaisaruleCloudOwnerEntry.D521.tsx"
        )
      ) {

        const importPattern =
          /import\s*\{\s*recoverCloudOwner\s*\}/g;

        const enabledPattern =
          /enabled=\{\s*window\.location\.origin\s*===\s*"https:\/\/paisarule\.com"\s*\}/g;

        const imports =
          code.match(importPattern) || [];

        const enabled =
          code.match(enabledPattern) || [];

        if (
          imports.length !== 1 ||
          enabled.length !== 1
        ) {
          this.error("Unexpected Native UI entry contract");
        }

        entryMatches++;

        return {
          code: code
            .replace(
              importPattern,
              "import { recoverCloudOwner, nativeAuthAvailable }"
            )
            .replace(
              enabledPattern,
              "enabled={nativeAuthAvailable()}"
            ),
          map: null
        };
      }

      return null;
    },

    generateBundle() {

      if (
        authMatches !== 1 ||
        entryMatches !== 1
      ) {

        this.error(
          "Expected exactly one Native auth and UI entry transformation"
        );
      }

      console.log(
        "NATIVE_AUTH_TRANSFORM=PASS"
      );

      console.log(
        "NATIVE_ENTRY_TRANSFORM=PASS"
      );
    }
  };
}

export default defineConfig({
  ...baseConfig,

  plugins: [
    nativeAuthTransport(),
    ...(baseConfig.plugins || [])
  ]
});