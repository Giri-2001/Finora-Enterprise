import type { Plugin } from "vite";

const ROOT = "/app/renderer/v2/storage/adapters/";

const BINDING =
    ROOT + "paisaruleCloudLoanDraftBinding.D521.ts";

const DOCUMENTS =
    ROOT + "paisaruleCloudLoanDocuments.D521.ts";

const PREVIEW =
    ROOT + "paisaruleCloudLoanDraftPreview.D521.ts";

const IMPORT = `
import {
    nativeLoanRendererOrigin,
    nativeLoanRendererFetch
} from "./paisaruleNativeLoanRenderer.T4R6C";
`;

function replaceExact(
    source: string,
    pattern: RegExp,
    replacement: string,
    expected: number,
    label: string
): string {

    const matches = Array.from(
        source.matchAll(pattern)
    );

    if (matches.length !== expected) {
        throw Error(
            "NATIVE_LOAN_SEAM_MISMATCH:" +
            label + ":" + matches.length
        );
    }

    return source.replace(pattern, replacement);
}

export function nativeLoanRendererBridge(): Plugin {

    return {

        name: "paisarule-native-loan-t4r6c2",

        enforce: "pre",

        transform(code, id) {

            const file = id
                .split("?")[0]
                .replace(/\\/g, "/");

            if (
    file.endsWith(
        "/app/renderer/v2/components/customers/office/CustomerOffice/components/useLoanStudio.ts"
    )
) {

    const output = replaceExact(
        code,
        /const target\s*=\s*new URL\(\s*route,\s*window\.location\.origin\s*\);\s*const xhr\s*=\s*new XMLHttpRequest\(\s*\);/g,
        `const target = new URL(
            route,
            nativeLoanRendererOrigin()
        );

        const xhr = createNativeLoanUploadXHR();`,
        1,
        "original-document-upload"
    );

    const uploadImport = `
        import {
            nativeLoanRendererOrigin
        } from "../../../../../storage/adapters/paisaruleNativeLoanRenderer.T4R6C";

        import {
            createNativeLoanUploadXHR
        } from "../../../../../storage/adapters/paisaruleNativeLoanUpload.T4R6C3";
    `;

    return {
        code: uploadImport + output,
        map: null
    };
}
if (
                file.endsWith(
                    ROOT + "paisaruleAuthenticatedLoanDraftController.D521.ts"
                )
            ) {
                const output = replaceExact(
                    code,
                    /window\.location\.origin\s*!==\s*"https:\/\/paisarule\.com"/g,
                    'nativeLoanRendererOrigin() !== "https://paisarule.com"',
                    1,
                    "authenticated-controller-origin"
                );

                return {
                    code:
                        'import { nativeLoanRendererOrigin } from "./paisaruleNativeLoanRenderer.T4R6C";\n' +
                        output,
                    map: null
                };
            }

            if (file.endsWith(BINDING)) {

                let output = replaceExact(
                    code,
                    /getOrigin:\s*\(\)\s*=>\s*window\.location\.origin/g,
                    "getOrigin: nativeLoanRendererOrigin",
                    1,
                    "draft-origin"
                );

                output = replaceExact(
                    output,
                    /fetchRequest:\s*\(input,\s*init\)\s*=>\s*globalThis\.fetch\(input,\s*init\)/g,
                    "fetchRequest: nativeLoanRendererFetch",
                    1,
                    "draft-fetch"
                );

                return {
                    code: IMPORT + output,
                    map: null
                };
            }

            if (
                file.endsWith(DOCUMENTS) ||
                file.endsWith(PREVIEW)
            ) {

                let output = replaceExact(
                    code,
                    /options\.origin\s*\?\?\s*window\.location\.origin/g,
                    "options.origin ?? nativeLoanRendererOrigin()",
                    2,
                    "document-origin"
                );

                output = replaceExact(
                    output,
                    /options\.fetchRequest\s*\?\?\s*globalThis\.fetch\.bind\(globalThis\)/g,
                    "nativeLoanRendererFetch",
                    2,
                    "document-fetch"
                );

                return {
                    code: IMPORT + output,
                    map: null
                };
            }

            return null;
        }
    };
}