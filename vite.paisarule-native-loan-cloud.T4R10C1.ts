import type { Plugin } from "vite";

const HELPER =
    "/app/renderer/v2/components/customers/office/CustomerOffice/components/LoanStudio.helpers.ts";

const PAGE =
    "/app/renderer/v2/pages/loans/LoansPage.tsx";

const STUDIO =
    "/app/renderer/v2/components/customers/office/CustomerOffice/components/useLoanStudio.ts";

const OLD_MODE = `const STORAGE_MODE_SESSION_KEY = "FINORA_STORAGE_MODE";

export function getAuthenticatedStorageMode(): StorageMode {
  try {
    const storedMode = window.sessionStorage.getItem(STORAGE_MODE_SESSION_KEY);

    if (storedMode === StorageMode.USB) {
      return StorageMode.USB;
    }

    if (storedMode === StorageMode.CLOUD) {
      return StorageMode.CLOUD;
    }

    return StorageMode.LOCAL;
  } catch {
    return StorageMode.LOCAL;
  }
}`;

const NEW_MODE = `
// Native Cloud distribution has no LOCAL or USB Loan authority.
// Verified Owner scope and transport authorization remain mandatory.
export function getAuthenticatedStorageMode(): StorageMode {
  return StorageMode.CLOUD;
}`;

function exact(
    code: string,
    previous: string,
    replacement: string,
    label: string
): string {
    if (code.split(previous).length !== 2) {
        throw Error("NATIVE_CLOUD_SEAM_MISMATCH:" + label);
    }

    return code.replace(previous, replacement);
}

export function transformNativeLoanCloudAuthority(
    source: string,
    id: string
): string | null {

    const file = id.replace(/\\/g, "/").split("?")[0];

    if (file.endsWith("/app/renderer/v2/pages/loans/Loans.tsx")) {

        const originalLocalMode =
            OLD_MODE.slice(
                OLD_MODE.indexOf("export function")
            ).replace(
                "export function",
                "function"
            );

        source = exact(
            source.replace(/\r\n/g, "\n"),
            originalLocalMode,
            `function getAuthenticatedStorageMode(): StorageMode {
  return StorageMode.CLOUD;
}`,
            "NATIVE_ALL_LOAN_STORAGE_CALLERS"
        );


        return exact(
            source.replace(/\r\n/g, "\n"),
            `const cloudPortfolioMode =
    getAuthenticatedStorageMode() === StorageMode.CLOUD ||
    window.location.origin === "https://paisarule.com";`,
            `const cloudPortfolioMode = true;`,
            "NATIVE_PORTFOLIO_MODE"
        );
    }

    if (file.endsWith(STUDIO)) {

        source = exact(
            source.replace(/\r\n/g, "\n"),
            `function requiresCloudLoanWorkspace(): boolean {

    return (
      getAuthenticatedStorageMode() === "CLOUD" ||
      (
        typeof window !== "undefined" &&
        window.location.origin === "https://paisarule.com"
      )
    );
  }`,
            `function requiresCloudLoanWorkspace(): boolean {
    return true;
  }`,
            "NATIVE_LOAN_WORKSPACE"
        );
    }

    if (file.endsWith(HELPER)) {
        return exact(
            source.replace(/\r\n/g, "\n"),
            OLD_MODE,
            NEW_MODE,
            "STORAGE_MODE"
        );
    }

    if (file.endsWith(PAGE)) {
        const code = source.replace(/\r\n/g, "\n");

        return exact(
            code,
            `const cloudStandardLoanMode =
    _props.authenticatedCloud === true;`,
            `const cloudStandardLoanMode = true;`,
            "STANDARD_LOAN_MODE"
        );
    }

    if (file.endsWith(STUDIO)) {
        const code = source.replace(/\r\n/g, "\n");

        const updated = exact(
            code,
            `!cloudSaveMountedRef.current ||
      window.location.origin !== "https://paisarule.com"`,
            `!cloudSaveMountedRef.current ||
      !paisaruleNativeLoanPlatform()`,
            "DOCUMENT_UPLOAD_ORIGIN"
        );

        return `
import {
    isNativeCustomerPlatform as paisaruleNativeLoanPlatform
} from "/app/renderer/v2/storage/adapters/paisaruleCloudCustomerTransport.D521";
` + updated;
    }

    return null;
}

export function nativeLoanCloudAuthority(): Plugin {

    return {
        name: "paisarule-native-loan-cloud-t4r10c1",
        enforce: "pre",

        transform(code, id) {

            const result =
                transformNativeLoanCloudAuthority(code, id);

            if (result === null) {
                return null;
            }

            return {
                code: result,
                map: null
            };
        }
    };
}