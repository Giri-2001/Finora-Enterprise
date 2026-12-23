import { defineConfig } from "vite";
import base from "./vite.paisarule-native-version-verified.T4R12";

const androidDraftAuthority = {
  name: "paisarule-android-draft-authority-t4r15",
  enforce: "pre" as const,

  transform(source: string, id: string) {

    const file = id.replace(/\\/g,"/").split("?")[0];

    if (!file.endsWith("/app/renderer/v2/storage/adapters/paisaruleAuthenticatedLoanDraftController.D521.ts")) return null;

    const guard =
      /window\.location\.origin\s*!==\s*["']https:\/\/paisarule\.com["']/g;

    if (
      [...source.matchAll(guard)].length !== 1 ||
      !source.includes("LOAN_CONTROLLER_ORIGIN_REQUIRED") ||
      !source.includes("LOAN_CONTROLLER_SCOPE_REQUIRED")
    ) {
      throw Error("ANDROID_DRAFT_AUTHORITY_MISMATCH");
    }

    const updated = source.replace(
      guard,
      'nativeLoanRendererOrigin() !== "https://paisarule.com"'
    );

    return {
      code:
        'import { nativeLoanRendererOrigin } from "/app/renderer/v2/storage/adapters/paisaruleNativeLoanRenderer.T4R6C";\n'
        + updated,
      map: null
    };
  }
};

export default defineConfig({
  ...base,
  plugins: [
    ...(base.plugins ?? []),
    androidDraftAuthority
  ]
});