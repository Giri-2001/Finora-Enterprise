import { defineConfig } from "vite";
import type { Plugin } from "vite";

import baseConfig from
  "./vite.paisarule-native-reception.config";

function nativeCloudStorage(): Plugin {

  const completed = new Set<string>();

  return {

    name: "paisarule-native-cloud-storage-r46",

    enforce: "pre",

    buildStart() {
      completed.clear();
    },

    transform(code, id) {

      const file = id.split("?")[0]
        .replace(/\\/g, "/");

      let result = code;

      const replaceExact = (
        pattern: RegExp,
        replacement: string,
        expected: number,
        label: string
      ) => {

        const matches = result.match(pattern) || [];

        if (matches.length !== expected) {
          this.error(
            label +
            " expected=" + expected +
            " actual=" + matches.length
          );
        }

        result = result.replace(
          pattern,
          replacement
        );
      };

      const nativeImport = `
import {
  nativeReceptionAvailable
} from "/paisarule-native/renderer/nativeReceptionTransport.ts";
`;

      const originGuard =
        /window\.location\.origin\s*!==\s*"https:\/\/paisarule\.com"/g;

      if (file.endsWith(
        "/app/renderer/v2/storage/storageManager.ts"
      )) {

        replaceExact(
          originGuard,
          "!nativeReceptionAvailable()",
          1,
          "Storage authorization"
        );

        replaceExact(
          /\[StorageMode\.LOCAL,\s*localStorageAdapter\],/g,
          "",
          1,
          "LOCAL adapter removal"
        );

        replaceExact(
          /\[StorageMode\.USB,\s*usbStorageAdapter\],/g,
          "",
          1,
          "USB adapter removal"
        );

        replaceExact(
          /import\s*\{\s*localStorageAdapter\s*\}\s*from\s*"\.\/adapters\/localStorage\.adapter";/g,
          "",
          1,
          "LOCAL adapter import removal"
        );

        replaceExact(
          /import\s*\{\s*usbStorageAdapter\s*\}\s*from\s*"\.\/adapters\/usbStorage\.adapter";/g,
          "",
          1,
          "USB adapter import removal"
        );

        replaceExact(
          /storageMode:\s*StorageMode\.USB,/g,
          "storageMode: StorageMode.CLOUD,",
          1,
          "Cloud default configuration"
        );

        replaceExact(
          /private cloudOwnerMode\s*=\s*false;/g,
          "private cloudOwnerMode = true;",
          1,
          "Cloud owner mode lock"
        );

        completed.add("STORAGE_MANAGER");

        return {
          code: nativeImport + result,
          map: null
        };
      }

      if (file.endsWith(
        "/app/renderer/v2/services/business/businessContextService.ts"
      )) {

        replaceExact(
          originGuard,
          "!nativeReceptionAvailable()",
          2,
          "Business context authorization"
        );

        completed.add("BUSINESS_CONTEXT");

        return {
          code: nativeImport + result,
          map: null
        };
      }

      if (file.endsWith(
        "/app/renderer/v2/storage/adapters/cloudStorage.adapter.ts"
      )) {

        replaceExact(
          originGuard,
          "!nativeReceptionAvailable()",
          1,
          "Verified settings identity authorization"
        );

        completed.add("CLOUD_ADAPTER");

        return {
          code: nativeImport + result,
          map: null
        };
      }

      if (file.endsWith(
        "/app/renderer/v2/storage/adapters/paisaruleCloudCustomerTransport.D521.ts"
      )) {

        replaceExact(
          /await request\(SESSION,\s*\{\s*"X-Paisarule-Browser-Session":\s*"1"\s*\}\)/g,
          "await readNativeVerifiedCloudSession()",
          1,
          "Cloud session transport"
        );

        // Customer read operations are NOT enabled here.
        // Their existing browser-only origin guard remains.
        // No arbitrary URL forwarding is introduced.

        completed.add("CUSTOMER_SESSION");

        return {
          code: `
import {
  readNativeVerifiedCloudSession
} from "/paisarule-native/renderer/nativeCloudSessionTransport.ts";
` + result,
          map: null
        };
      }

      return null;
    },

    generateBundle() {

      for (const name of [
        "STORAGE_MANAGER",
        "BUSINESS_CONTEXT",
        "CLOUD_ADAPTER",
        "CUSTOMER_SESSION"
      ]) {

        if (!completed.has(name)) {
          this.error(
            "Missing Native Cloud transform: " + name
          );
        }

        console.log(
          "NATIVE_" + name + "_TRANSFORM=PASS"
        );
      }
    }
  };
}

export default defineConfig({

  ...baseConfig,

  plugins: [
    nativeCloudStorage(),
    ...(baseConfig.plugins || [])
  ]
});