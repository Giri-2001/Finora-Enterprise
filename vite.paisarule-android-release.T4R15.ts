import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import base from "./vite.paisarule-native-version-verified.T4R12";

const controllerPath =
    "app/renderer/v2/storage/adapters/" +
    "paisaruleAuthenticatedLoanDraftController.D521.ts";

const nativeImport =
    'import { nativeLoanRendererOrigin } from "./paisaruleNativeLoanRenderer.T4R6C";\n';

function verifyAndroidDraftAuthority(
    source: string,
    original: string
): void {

    const guard =
        /window\.location\.origin\s*!==\s*"https:\/\/paisarule\.com"/g;

    const nativeGuard =
        /nativeLoanRendererOrigin\(\)\s*!==\s*"https:\/\/paisarule\.com"/g;

    if (
        [...original.matchAll(guard)].length !== 1 ||
        [...original.matchAll(nativeGuard)].length !== 0 ||
        !original.includes("LOAN_CONTROLLER_ORIGIN_REQUIRED") ||
        !original.includes("LOAN_CONTROLLER_SCOPE_REQUIRED")
    ) {
        throw Error("ANDROID_ORIGINAL_DRAFT_AUTHORITY_MISMATCH");
    }

    const expected = nativeImport + original.replace(
        guard,
        'nativeLoanRendererOrigin() !== "https://paisarule.com"'
    );

    if (
        source !== expected ||
        [...source.matchAll(guard)].length !== 0 ||
        [...source.matchAll(nativeGuard)].length !== 1 ||
        !source.includes("LOAN_CONTROLLER_ORIGIN_REQUIRED") ||
        !source.includes("LOAN_CONTROLLER_SCOPE_REQUIRED")
    ) {
        throw Error("ANDROID_TRANSFORMED_DRAFT_AUTHORITY_MISMATCH");
    }
}

const androidDraftAuthority = {
    name: "paisarule-android-draft-authority-t4r15",
    enforce: "pre" as const,

    transform(source: string, id: string) {

        const file = id.replace(/\\/g, "/").split("?")[0];

        if (!file.endsWith("/" + controllerPath)) {
            return null;
        }

        const original = readFileSync(
            resolve(process.cwd(), controllerPath),
            "utf8"
        );

        verifyAndroidDraftAuthority(source, original);

        console.log("ANDROID_DRAFT_AUTHORITY_VERIFIED=EXACT_NATIVE_TRANSFORM");

        return null;
    }
};

export default defineConfig({
    ...base,
    plugins: [
        ...(base.plugins ?? []),
        androidDraftAuthority
    ]
});