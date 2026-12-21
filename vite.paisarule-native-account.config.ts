import { defineConfig } from "vite";

import baseConfig from
  "./vite.paisarule-native-cloud.config";

import {
  nativeAccountTransform
} from "./paisarule-native/renderer/nativeAccountTransform.R167.mjs";

const destination =
  process.env.PAISARULE_NATIVE_ACCOUNT_OUT;

if (
  !destination ||
  !destination.trim()
) {

  throw Error(
    "NATIVE_ACCOUNT_BUILD_DESTINATION_REQUIRED"
  );
}

const account = nativeAccountTransform();

const transformed = new Set<string>();

const trackedAccount = {

  ...account,

  transform(code:string,id:string) {

    const result =
      account.transform(code,id);

    if (result) {

      const name =
        id.split("?")[0]
          .replace(/\\/g,"/")
          .split("/")
          .pop();

      if (name) {

        transformed.add(name);
      }

      console.log(
        "NATIVE_ACCOUNT_TRANSFORM="+name
      );
    }

    return result;
  },

  buildEnd(error?:Error) {

    if (error) return;

    const required = [

      "PaisaruleCloudPasswordRecovery.D521.tsx",

      "paisaruleRegistrationLocalClient.ts",

      "usePaisaruleUsernameAvailability.ts"
    ];

    for (const name of required) {

      if (!transformed.has(name)) {

        throw Error(
          "NATIVE_ACCOUNT_TRANSFORM_MISSING:"+name
        );
      }
    }

    console.log(
      "NATIVE_ACCOUNT_TRANSFORMS=3/3"
    );
  }
};

import { nativeCustomerWriteBridge } from "./vite.paisarule-native-customer-write.T3R37I2";

export default defineConfig({

  ...baseConfig,

  plugins:[

    nativeCustomerWriteBridge(),
    trackedAccount,

    ...(baseConfig.plugins || [])
  ],

  build:{

    ...baseConfig.build,

    outDir:destination,

    emptyOutDir:false,

    manifest:true
  }
});