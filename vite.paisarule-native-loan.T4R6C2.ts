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

            // PAISARULE T5-R7E8C5A
            if (
                id.split("?")[0].replace(/\\/g, "/").endsWith(
                    "/app/renderer/v2/pages/accounts/AccountsOffice.tsx"
                )
            ) {
                return {
                    code: transformNativeAccountsNote(code),
                    map: null
                };
            }


            // PAISARULE T5-R7E8C4B
            if (
                id.split("?")[0].replace(/\\/g, "/").endsWith(
                    "/app/renderer/v2/pages/collections/CollectionsOffice.tsx"
                )
            ) {
                code = transformNativeReceiptLifecycle(code);
            }


            // PAISARULE T5-R7E8C4A
            if (
                id.split("?")[0].replace(/\\/g, "/").endsWith(
                    "/app/renderer/v2/pages/collections/CollectionsOffice.tsx"
                )
            ) {
                const imageAnchor =
                    "await finoraR161CreateReceiptImage(verifiedReceipt)";

                if (code.split(imageAnchor).length !== 2) {
                    throw Error("NATIVE_RECEIPT_IMAGE_ANCHOR_MISMATCH");
                }

                code = code.replace(
                    imageAnchor,
                    "await createVerifiedNativeReceiptImage(verifiedReceipt, receiptScope)"
                );

                code += "\n" + "\ntype NativeReceiptImageResult =\n    Awaited\u003cReturnType\u003ctypeof finoraR161CreateReceiptImage\u003e\u003e;\n\nlet nativeReceiptImageMemory: {\n    key: string;\n    result: NativeReceiptImageResult;\n    expiresAt: number;\n} | undefined;\n\nlet nativeReceiptImageExpiry:\n    ReturnType\u003ctypeof setTimeout\u003e | undefined;\n\nfunction clearNativeReceiptImageMemory() {\n    nativeReceiptImageMemory = undefined;\n\n    if (nativeReceiptImageExpiry !== undefined) {\n        clearTimeout(nativeReceiptImageExpiry);\n        nativeReceiptImageExpiry = undefined;\n    }\n}\n\nasync function createVerifiedNativeReceiptImage(\n    receipt: Parameters\u003ctypeof finoraR161CreateReceiptImage\u003e[0],\n    scope: ReturnType\u003ctypeof requireCollectionCloudScope\u003e\n): Promise\u003cNativeReceiptImageResult\u003e {\n    assertCollectionCloudScope(scope);\n\n    const key = JSON.stringify([scope, receipt]);\n\n    if (\n        nativeReceiptImageMemory \u0026\u0026\n        nativeReceiptImageMemory.key === key \u0026\u0026\n        nativeReceiptImageMemory.expiresAt \u003e Date.now()\n    ) {\n        assertCollectionCloudScope(scope);\n\n        return nativeReceiptImageMemory.result;\n    }\n\n    clearNativeReceiptImageMemory();\n\n    const result = await finoraR161CreateReceiptImage(receipt);\n\n    assertCollectionCloudScope(scope);\n\n    if (\n        result.blob.type !== \"image/png\" ||\n        !result.dataUrl.startsWith(\"data:image/png;base64,\")\n    ) {\n        throw Error(\"NATIVE_RECEIPT_IMAGE_INVALID\");\n    }\n\n    nativeReceiptImageMemory = {\n        key,\n        result,\n        expiresAt: Date.now() + 30000\n    };\n\n    nativeReceiptImageExpiry = setTimeout(\n        clearNativeReceiptImageMemory,\n        30000\n    );\n\n    return result;\n}\n";
            }


            // PAISARULE T5-R7E8C3
            if (
                id.split("?")[0].replace(/\\/g, "/").endsWith(
                    "/app/renderer/v2/components/collections/collectionStudio/CollectionHistory.tsx"
                )
            ) {
                return {
                    code: transformNativeCollectionHistory(code),
                    map: null
                };
            }


            // PAISARULE T5-R7E8C2
            if (
                id.split("?")[0].replace(/\\/g, "/").endsWith(
                    "/app/renderer/v2/services/collection/collectionReadMetadata.D521.ts"
                )
            ) {
                const anchor = "customerService.getAll(),";

                if (code.split(anchor).length !== 2) {
                    throw Error("NATIVE_METADATA_READ_ANCHOR_MISMATCH");
                }

                const helper = "\nconst nativeMetadataPending = new Map\u003c\n    string,\n    ReturnType\u003ctypeof customerService.getAll\u003e\n\u003e();\n\nfunction readNativeCollectionCustomers() {\n    const scope = requireCollectionCloudScope();\n    const key = JSON.stringify(scope);\n\n    const existing = nativeMetadataPending.get(key);\n\n    if (existing) {\n        return existing.then(result =\u003e {\n            assertCollectionCloudScope(scope);\n            return result;\n        });\n    }\n\n    const request = Promise.resolve().then(async () =\u003e {\n        assertCollectionCloudScope(scope);\n\n        const result = await customerService.getAll();\n\n        assertCollectionCloudScope(scope);\n\n        return result;\n    });\n\n    nativeMetadataPending.set(key, request);\n\n    const clear = () =\u003e {\n        if (nativeMetadataPending.get(key) === request) {\n            nativeMetadataPending.delete(key);\n        }\n    };\n\n    request.then(clear, clear);\n\n    return request;\n}\n";

                return {
                    code: code.replace(
                        anchor,
                        "readNativeCollectionCustomers(),"
                    ) + "\n" + helper,
                    map: null
                };
            }


            // PAISARULE T6-R4-I2-R2B
            // Customer finance is now wired in authoritative source.
            // Validate the permanent connection without rewriting
            // origin checks, imports, or session authority.
            const customerFinanceFile = id
                .split("?")[0]
                .replace(/\\/g, "/");

            function requireFinanceSource(
                markers: readonly string[],
                label: string
            ): void {
                for (const marker of markers) {
                    if (!code.includes(marker)) {
                        throw Error(label + ": " + marker);
                    }
                }
            }

            if (
                customerFinanceFile.endsWith(
                    "/app/renderer/v2/components/customers/hub/CustomerDepartment.tsx"
                )
            ) {
                requireFinanceSource([
                    "async function assertNativeCustomerFinanceAuthority()",
                    "if (nativeCustomerRead || websiteAuthenticatedCloud) {",
                    "await readWebsiteCloudCustomerFinance(",
                    "? assertNativeCustomerFinanceAuthority",
                    "const session = await readNativeCustomerOwnerSession();",
                    "NATIVE_CUSTOMER_FINANCE_SCOPE_REQUIRED",
                    "NATIVE_CUSTOMER_FINANCE_SCOPE_CHANGED",
                    "session.binding !== nativeBinding",
                    "session.ownerId !== scope.ownerId",
                    "session.businessId !== scope.businessId",
                    "session.branchId !== scope.branchId",
                    "verified.binding !== nativeBinding",
                    "verified.ownerId !== scope.ownerId",
                    "verified.businessId !== scope.businessId",
                    "verified.branchId !== scope.branchId",
                    "revision !== storageManager.getLifecycleRevision()",
                    'storageManager.getDataContext() !== "REAL"',
                    "nativeRevoked",
                    "verifiedFinanceRead = true;",
                    "CLOUD_CUSTOMER_FINANCE_SCOPE_CHANGED"
                ], "NATIVE_CUSTOMER_FINANCE_GUARD_MISMATCH");

                console.log(
                    "NATIVE_CUSTOMER_FINANCE_CONNECTION=PASS"
                );

                return { code, map: null };
            }

            if (
                customerFinanceFile.endsWith(
                    "/app/renderer/v2/components/customers/office/CustomerOfficeController/mappers/customerOfficeMapper.ts"
                )
            ) {
                requireFinanceSource([
                    "nativeAuthority?: () => Promise<void>",
                    "if (nativeAuthority) {",
                    'window.location.origin !== "https://paisarule.com"',
                    "WEBSITE_FINANCE_ORIGIN_REQUIRED",
                    "const loans = await readAccountsCloudLoans();",
                    "const collections = await readApprovedCustomerFinancialRecords();",
                    "CUSTOMER_FINANCIAL_SUMMARY_UNAVAILABLE",
                    "UNVERIFIED_CUSTOMER_OUTSTANDING"
                ], "NATIVE_CUSTOMER_FINANCE_ORIGIN_MISMATCH");

                const authorityChecks =
                    code.split("await nativeAuthority();").length - 1;

                if (authorityChecks !== 4) {
                    throw Error(
                        "NATIVE_CUSTOMER_FINANCE_AUTHORITY_COUNT_MISMATCH"
                    );
                }

                if (
                    code.includes(
                        "const collections = await readApprovedCloudCollections(loans);"
                    ) ||
                    code.includes(
                        "paisaruleNativeCustomerFinancePlatform"
                    )
                ) {
                    throw Error(
                        "NATIVE_CUSTOMER_FINANCE_LEGACY_REWRITE_PRESENT"
                    );
                }

                console.log(
                    "NATIVE_CUSTOMER_EXPRESS_FINANCE=PASS"
                );

                console.log(
                    "NATIVE_CUSTOMER_FINANCE_ORIGIN=PASS"
                );

                return { code, map: null };
            }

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

            if (
                file.endsWith(
                    ROOT + "paisaruleCloudCollectionTransport.D521.ts"
                )
            ) {
                let output = replaceExact(
                    code,
                    /getOrigin:\s*\(\)\s*=>\s*window\.location\.origin/g,
                    "getOrigin: nativeLoanRendererOrigin",
                    1,
                    "collection-origin"
                );

                output = replaceExact(
                    output,
                    /fetchRequest:\s*\(input,\s*init\)\s*=>\s*globalThis\.fetch\(input,\s*init\)/g,
                    "fetchRequest: nativeLoanRendererFetch",
                    1,
                    "collection-fetch"
                );

                return {
                    code: IMPORT + output,
                    map: null
                };
            }

            if (file.endsWith("/app/renderer/v2/services/reports/reportPdfService.ts")) {
                let output = replaceExact(
                    code,
                    /async function writeNativePdf\(\s*document:\s*jsPDF,\s*fileName:\s*string,\s*\)/g,
                    "async function writeNativePdf(document: jsPDF, fileName: string, reportScope: string)",
                    1,
                    "report-cache-scope"
                );

                output = replaceExact(
                    output,
                    /await Filesystem\.writeFile\(\s*(\{\s*path:\s*`\$\{REPORT_FOLDER\}\/\$\{safeFileName\}`,\s*data:\s*base64,\s*directory:\s*Directory\.Cache,\s*recursive:\s*true,\s*\})\s*\)/g,
                    "await Filesystem.writeFile(nativeReceiptArguments(reportScope, $1))",
                    1,
                    "report-cache-binding"
                );

                output = replaceExact(
                    output,
                    /const fileUri = await writeNativePdf\(document, fileName\);/g,
                    "const reportScope = nativeReceiptScope();\n    const fileUri = await writeNativePdf(document, fileName, reportScope);",
                    1,
                    "report-share-scope"
                );

                output = replaceExact(
                    output,
                    /await Share\.share\(\s*\{\s*title:\s*options\.title\s*\?\?\s*"PAISARULE Report",\s*text:\s*options\.text\s*\?\?\s*"PAISARULE Report",\s*files:\s*\[fileUri\],\s*dialogTitle:\s*options\.dialogTitle\s*\?\?\s*"Share PAISARULE Report",\s*\}\s*\)/g,
                    `await Share.share(nativeReceiptArguments(reportScope, {
                        title: options.title ?? "PAISARULE Report",
                        files: [fileUri],
                        dialogTitle: options.dialogTitle ?? "Share PAISARULE Report",
                    }))`,
                    1,
                    "report-share-binding"
                );

                // Android Save binding is owned by reportPdfService.ts.
                // Fail closed if its verified guard or dispatch changes.
                const verifiedReportSaveBoundary = "const scope = getReportPrintScope();\n\n      if (\n        !scope ||\n        typeof scope.binding !== \"string\" ||\n        !/^[a-f0-9]{64}$/i.test(scope.binding)\n      ) {\n        throw new Error(\"REPORT_SAVE_SCOPE_REQUIRED\");\n      }\n\n      void paisarulePdfNative.savePdfAs({\n        binding: scope.binding,\n        fileName: safeFileName,\n        dataBase64,\n      })";

                const normalizedReportSave = output.replace(/\r\n/g, "\n");

                if (normalizedReportSave.split(verifiedReportSaveBoundary).length !== 2) {
                    throw Error("NATIVE_LOAN_SEAM_MISMATCH:report-save-authority");
                }

                // Android Print binding is owned by reportPdfService.ts.

                // Windows Print dispatch is owned by reportPdfService.ts.


                return {
                    code: 'import { nativeReceiptArguments, nativeReceiptScope } from "/app/renderer/v2/storage/adapters/paisaruleNativeReceiptBinding.T5";\n' + output,
                    map: null
                };
            }

            if (file.endsWith("/app/renderer/v2/pages/collections/CollectionsOffice.tsx")) {
                const output = replaceExact(
                    code,
                    /await gallery\.saveReceiptPngToGallery\(\s*\{\s*receiptType:\s*"collection",\s*filename,\s*pngBase64:\s*result\.dataUrl\.split\(","\)\[1\],\s*\}\s*\)/g,
                    `await gallery.saveReceiptPngToGallery({
                        ...nativeReceiptArguments(receiptScope, {
                            receiptType: "collection" as const,
                            filename,
                            pngBase64: result.dataUrl.split(",")[1],
                        })
                    })`,
                    1,
                    "collection-gallery-binding"
                );

                const cacheOutput = replaceExact(
                    output,
                    /await Filesystem\.writeFile\(\s*(\{[^}]*?(?:\$\{[^}]*\}[^}]*?)*\})\s*\)/g,
                    "await Filesystem.writeFile(nativeReceiptArguments(receiptScope, $1))",
                    2,
                    "collection-cache-binding"
                );

                const shareOutput = replaceExact(
                    cacheOutput,
                    /await Share\.share\(\s*(\{\s*title:\s*"PAISARULE Collection Receipt",\s*files:\s*\[saved\.uri\],\s*dialogTitle:\s*"Share collection receipt photo",\s*\})\s*\)/g,
                    "await Share.share(nativeReceiptArguments(receiptScope, $1))",
                    1,
                    "collection-share-binding"
                );

                return {
                    code: 'import { nativeReceiptArguments } from "/app/renderer/v2/storage/adapters/paisaruleNativeReceiptBinding.T5";\n' + shareOutput,
                    map: null
                };
            }

            if (file.endsWith("/app/renderer/v2/pages/loans/Loans.tsx")) {
                const scoped = replaceExact(
                    code,
                    /const finoraNativePhotoShare = async \(\s*loan: Record<string, unknown>,\s*\): Promise<void> => \{/g,
                    "$&\n        const nativeLoanReceiptScope = nativeReceiptScope();",
                    1,
                    "loan-receipt-scope"
                );
                const cached = replaceExact(
                    scoped,
                    /await filesystem\.writeFile\(\s*(\{[^}]*?(?:\$\{[^}]*\}[^}]*?)*\})\s*\)/g,
                    "await filesystem.writeFile(nativeReceiptArguments(nativeLoanReceiptScope, $1))",
                    2,
                    "loan-receipt-cache"
                );
                const shared = replaceExact(
                    cached,
                    /await share\.share\(\s*(\{\s*title:\s*"PAISARULE Loan Receipt",\s*files:\s*\[saved\.uri\],\s*dialogTitle:\s*"Share receipt photo",\s*\})\s*\)/g,
                    "await share.share(nativeReceiptArguments(nativeLoanReceiptScope, $1))",
                    1,
                    "loan-receipt-share"
                );
                const galleryScoped = replaceExact(
                    shared,
                    /try\s*\{\s*const result = await createLoanReceiptPng\(loan\);/g,
                    "try {\n        const nativeGalleryScope = androidActionProcessing && action === \"download\" ? nativeReceiptScope() : \"\";\n        const result = await createLoanReceiptPng(loan);",
                    1,
                    "loan-gallery-scope"
                );
                const galleryOutput = replaceExact(
                    galleryScoped,
                    /await nativeGallery\.saveReceiptPngToGallery\(\s*(\{\s*receiptType:\s*"loan",\s*filename,\s*pngBase64:\s*result\.dataUrl\.split\(","\)\[1\],\s*\})\s*\)/g,
                    "await nativeGallery.saveReceiptPngToGallery(nativeReceiptArguments(nativeGalleryScope, $1))",
                    1,
                    "loan-gallery-binding"
                );
                return {
                    code: 'import { nativeReceiptArguments, nativeReceiptScope } from "/app/renderer/v2/storage/adapters/paisaruleNativeReceiptBinding.T5";\n' + galleryOutput,
                    map: null
                };
            }

            if (file.endsWith("/app/renderer/v2/components/collections/collectionStudio/PaymentDetails.tsx")) {
                let output = replaceExact(
                    code,
                    /let receiptWindow:Window\|null=null;/g,
                    "$&\n    let nativePrintScope: string | null = null;",
                    1,
                    "collection-print-scope"
                );

                output = replaceExact(
                    output,
                    /if\(printReceipt\)\{\s*receiptWindow=window\.open\(/g,
                    "if(printReceipt && receiptCapacitor.isNativePlatform() && receiptCapacitor.getPlatform() === \"android\") {\n            nativePrintScope = nativeReceiptScope();\n            const prepared = await nativeCollectionPrint.prepare(nativeReceiptArguments(nativePrintScope, {}));\n            if (prepared.success !== true || prepared.prepared !== true || currentRecoveryScope() !== originalSaveScope || !recoveryMounted.current) {\n                throw Error(\"Native receipt preparation failed. No collection was saved.\");\n            }\n            nativeReceiptArguments(nativePrintScope, {});\n        } else if(printReceipt){\n            receiptWindow=window.open(",
                    1,
                    "collection-print-preflight"
                );

                output = replaceExact(
                    output,
                    /if\(receiptWindow\)\{\s*const receiptData=/g,
                    "if(receiptWindow || nativePrintScope !== null){\n            const receiptData=",
                    1,
                    "collection-print-output-branch"
                );

                output = replaceExact(
                    output,
                    /printCollectionReceipt\(\s*receiptData,\s*receiptWindow\s*\);/g,
                    "if (nativePrintScope !== null) {\n                const html = buildNativeCollectionReceiptHtml(receiptData);\n                const opened = await nativeCollectionPrint.preview(nativeReceiptArguments(nativePrintScope, { html }));\n                if (opened.success !== true || opened.previewOpened !== true) throw Error(\"NATIVE_RECEIPT_PREVIEW_FAILED\");\n            } else if (receiptWindow) {\n                printCollectionReceipt(receiptData, receiptWindow);\n            }",
                    1,
                    "collection-print-dispatch"
                );

                output = replaceExact(
                    output,
                    /function printCollectionReceipt\(\s*data: Omit<ReturnType<typeof buildSaveData>, "receiptSnapshot"> & \{\s*receiptSnapshot\?: unknown;\s*\},\s*receiptWindow: Window,\s*\): void \{/g,
                    "function buildNativeCollectionReceiptHtml(data: Omit<ReturnType<typeof buildSaveData>, \"receiptSnapshot\"> & { receiptSnapshot?: unknown }): string {",
                    1,
                    "collection-print-html-function"
                );

                output = replaceExact(
                    output,
                    /receiptWindow\.document\.open\(\);\s*receiptWindow\.document\.write\(`/g,
                    "return `",
                    1,
                    "collection-print-html-start"
                );

                output = replaceExact(
                    output,
                    /`\);\s*receiptWindow\.document\.close\(\);\s*receiptWindow\.focus\(\);\s*\}/g,
                    "`;\n  }\n\n  function printCollectionReceipt(data: Parameters<typeof buildNativeCollectionReceiptHtml>[0], receiptWindow: Window): void {\n    const html = buildNativeCollectionReceiptHtml(data);\n    receiptWindow.document.open();\n    receiptWindow.document.write(html);\n    receiptWindow.document.close();\n    receiptWindow.focus();\n  }",
                    1,
                    "collection-print-html-end"
                );

                return {
                    code: 'import { Capacitor as receiptCapacitor, registerPlugin as registerReceiptPlugin } from "@capacitor/core";\n' +
                          'import { nativeReceiptArguments, nativeReceiptScope } from "/app/renderer/v2/storage/adapters/paisaruleNativeReceiptBinding.T5";\n' +
                          'const nativeCollectionPrint = registerReceiptPlugin<{ prepare(options: { binding: string }): Promise<{ success: boolean; prepared: boolean }>; preview(options: { binding: string; html: string }): Promise<{ success: boolean; previewOpened: boolean }> }>("PaisaruleReceiptPrint");\n' +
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
function transformNativeCollectionHistory(source: string): string {
    function replaceOne(
        input: string,
        pattern: RegExp,
        replacement: string
    ): string {
        const flags = pattern.flags.includes("g")
            ? pattern.flags
            : pattern.flags + "g";

        const hits = input.match(
            new RegExp(pattern.source, flags)
        ) || [];

        if (hits.length !== 1) {
            throw Error(
                "NATIVE_HISTORY_ANCHOR_MISMATCH: " +
                pattern.source
            );
        }

        return input.replace(pattern, replacement);
    }

    let output = source;

    output = replaceOne(
        output,
        /const \[history, setHistory\] = useState<CollectionHistoryRecord\[\]>\(\[\]\);/,
        'const [history, setHistory] = useState<CollectionHistoryRecord[]>([]);\n' +
        '  const [historyReadFailed, setHistoryReadFailed] = useState(false);'
    );

    output = replaceOne(
        output,
        /setHistory\(loanCollections\);/,
        'setHistoryReadFailed(false);\n        setHistory(loanCollections);'
    );

    output = replaceOne(
        output,
        /(catch \(error\) \{\s*console\.error\("PAISARULE COLLECTION HISTORY LOAD ERROR:", error\);\s*if \(!cancelled\) \{\s*)setHistory\(\[\]\);/,
        '$1setHistoryReadFailed(true);\n          setHistory([]);'
    );

    output = replaceOne(
        output,
        />\s*No collection history\s*</,
        '>{historyReadFailed ? "Collection history unavailable" : "No collection history"}<'
    );

    return output;
}

function transformNativeReceiptLifecycle(source: string): string {
    function replaceOne(
        input: string,
        anchor: string,
        replacement: string
    ): string {
        if (input.split(anchor).length !== 2) {
            throw Error(
                "NATIVE_RECEIPT_LIFECYCLE_ANCHOR_MISMATCH: " +
                anchor
            );
        }

        return input.replace(anchor, replacement);
    }

    let output = source;

    const stateAnchor =
        'const [shareReceiptWorking, setShareReceiptWorking] = useState(false);';

    output = replaceOne(
        output,
        stateAnchor,
        stateAnchor + `
    useEffect(() => {
        const invalidateReceiptOutput = () => {
            clearNativeReceiptImageMemory();
            setShareReceiptSelectedKey("");
            setShareReceiptPreviewUrl("");
        };

        window.addEventListener(
            "FINORA_COLLECTION_UPDATED",
            invalidateReceiptOutput
        );

        window.addEventListener(
            "FINORA_LOAN_UPDATED",
            invalidateReceiptOutput
        );

        if (!receiptWorkspaceOpen) {
            invalidateReceiptOutput();
        }

        return () => {
            clearNativeReceiptImageMemory();

            window.removeEventListener(
                "FINORA_COLLECTION_UPDATED",
                invalidateReceiptOutput
            );

            window.removeEventListener(
                "FINORA_LOAN_UPDATED",
                invalidateReceiptOutput
            );
        };
    }, [receiptWorkspaceOpen]);
`
    );

    output = replaceOne(
        output,
        'setShareReceiptPreviewUrl(result.dataUrl);',
        `if (
            result.blob.type !== "image/png" ||
            !result.dataUrl.startsWith("data:image/png;base64,")
        ) {
            throw Error("NATIVE_RECEIPT_PREVIEW_INVALID");
        }

        assertCollectionCloudScope(receiptScope);
        setShareReceiptPreviewUrl(result.dataUrl);`
    );

    const alertPattern =
        /window\.alert\(\s*"Unable to create the receipt image\. No receipt was shared\.",\s*\);/g;

    const matches = output.match(alertPattern) || [];

    if (matches.length !== 1) {
        throw Error("NATIVE_RECEIPT_ALERT_ANCHOR_MISMATCH");
    }

    output = output.replace(
        alertPattern,
        `void showFinoraDialog({
            kind: "error",
            heading: action === "preview"
                ? "Receipt Preview Unavailable"
                : "Receipt Output Unavailable",
            message:
                "Receipt output could not be completed. Please refresh and try again.",
            confirmLabel: "Close"
        });`
    );

    return output;
}

function transformNativeAccountsNote(source: string): string {
    const pattern =
        /<div\s+role="note"\s+style=\{\{[^}]*\}\}\s*>\s*Loan disbursements, processing fees and approved collections\.\s*<\/div>/g;

    const matches = source.match(pattern) || [];

    if (matches.length !== 1) {
        throw Error("NATIVE_ACCOUNTS_NOTE_ANCHOR_MISMATCH");
    }

    return source.replace(pattern, "");
}
