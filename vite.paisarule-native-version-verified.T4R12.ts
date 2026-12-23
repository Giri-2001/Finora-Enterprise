import { defineConfig } from "vite";
import type { Plugin } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import baseConfig from
    "./vite.paisarule-native-account.config";

const metadata = JSON.parse(
    readFileSync(
        resolve(process.cwd(), "package.json"),
        "utf8"
    )
);

const version = metadata.version;

if (
    typeof version !== "string" ||
    !/^\d+\.\d+\.\d+$/.test(version)
) {
    throw Error("INVALID_COMMON_RELEASE_VERSION");
}

function verifiedReleaseVersion(): Plugin {
    let transformed = 0;

    const isFooter = (id: string) =>
        id.replace(/\\/g, "/")
          .split("?")[0]
          .endsWith(
            "/ReceptionFooter/PaisaruleCloudFooter.D521.tsx"
          );

    return {
        name: "paisarule-verified-common-release-version",
        enforce: "pre",

        transform(code, id) {
            if (!isFooter(id)) return;

            const pattern =
              /import\s*\{\s*version\s+as\s+packageVersion\s*\}\s*from\s*["'][^"']*package\.json["'];/g;

            const matches = code.match(pattern) || [];

            if (matches.length !== 1) {
                throw Error(
                    "EXACT_RECEPTION_VERSION_IMPORT_REQUIRED"
                );
            }

            transformed++;

            return {
                code: code.replace(
                    pattern,
                    "const packageVersion = " +
                    JSON.stringify(version) + ";"
                ),
                map: null
            };
        },

        buildEnd(error) {
            if (!error && transformed !== 1) {
                throw Error(
                    "RECEPTION_VERSION_TRANSFORM_NOT_VERIFIED"
                );
            }
        },

        generateBundle(_options, bundle) {
            const chunks = Object.values(bundle).filter(
                item => item.type === "chunk"
            );

            const footerChunks = chunks.filter(
                chunk =>
                    Object.keys(chunk.modules).some(isFooter)
            );

            if (footerChunks.length < 1) {
                throw Error(
                    "RECEPTION_FOOTER_NOT_IN_RELEASE"
                );
            }

            const versionPresent = chunks.some(
                chunk => chunk.code.includes(version)
            );

            if (!versionPresent) {
                throw Error(
                    "COMMON_VERSION_NOT_IN_RELEASE_ASSETS"
                );
            }

            console.log(
                "PAISARULE_RECEPTION_VERSION_PROOF=" + version
            );

            console.log(
                "PAISARULE_RECEPTION_FOOTER_INCLUDED=PASS"
            );
        }
    };
}

export default defineConfig({
    ...baseConfig,
    plugins: [
        verifiedReleaseVersion(),
        ...(baseConfig.plugins || [])
    ]
});