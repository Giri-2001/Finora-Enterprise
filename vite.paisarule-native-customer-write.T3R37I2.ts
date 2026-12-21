import type { Plugin } from "vite";

const WRITE =
    "paisaruleCloudCustomerWriteTransport.D521.ts";

const EDIT =
    "paisaruleCustomerEditTransport.D521.ts";

const MEDIA =
    "paisaruleCloudCustomerMediaTransport.D521.ts";

const DEPARTMENT = "CustomerDepartment.tsx";

const DEPARTMENT_PATH =
    "/app/renderer/v2/components/customers/hub/"+DEPARTMENT;

const TARGETS = [WRITE,EDIT,MEDIA,DEPARTMENT];

const ROOT = "/app/renderer/v2/storage/adapters/";

const IMPORT = `
import {
    nativeCustomerWriteFetch,
    nativeCustomerWritePlatform
} from "./paisaruleNativeCustomerWriteTransport.T3R37I2";
`;

function exact(
    source:string,
    anchor:string,
    replacement:string
): string {

    const first = source.indexOf(anchor);

    if (first < 0)
        throw Error("NATIVE_WRITE_ANCHOR_MISSING:"+anchor);

    if (first !== source.lastIndexOf(anchor))
        throw Error("NATIVE_WRITE_ANCHOR_DUPLICATE:"+anchor);

    return source.replace(anchor,()=>replacement);
}

export function nativeCustomerWriteBridge(): Plugin {

    const completed = new Set<string>();

    return {

        name:"paisarule-native-customer-write-t3r37i2",

        enforce:"pre",

        buildStart(){

            completed.clear();
        },

        transform(code,id){

            const file = id.split("?")[0]
                .replace(/\\/g,"/");

            if (file.endsWith(DEPARTMENT_PATH)) {

                // TASK3 R37N8D6L-R4:
                // The Department now owns its native Wizard authority.
                // Verify the accepted implementation without rewriting it.

                const required = [
                    "const nativeWizardReady =",
                    "nativeWizardAuthority !== null",
                    "cloudIdentity.scopeKey === cardScopeKey",
                    "cloudIdentity.revision === nativeWizardAuthority.revision",
                    'storageManager.getDataContext() === "REAL"',
                    "nativeWizardAuthority?.revision !== storageManager.getLifecycleRevision()",
                    "showCustomerWizard && (!nativeCustomerRead || nativeWizardReady)",
                    "addCustomerDisabled={nativeCustomerRead && !nativeWizardReady}",
                    "nativeExpectedScope={nativeCustomerRead"
                ];

                for (const marker of required) {

                    if (!code.includes(marker)) {
                        throw Error(
                            "NATIVE_DEPARTMENT_AUTHORITY_MISSING:"+marker
                        );
                    }
                }

                const revisionGuard =
                    "nativeWizardAuthority?.revision !== storageManager.getLifecycleRevision()";

                if (code.split(revisionGuard).length !== 3) {
                    throw Error(
                        "NATIVE_DEPARTMENT_ADD_EDIT_GUARD_MISMATCH"
                    );
                }

                if (code.includes("TASK3 read-only preview")) {
                    throw Error(
                        "NATIVE_DEPARTMENT_OBSOLETE_PREVIEW_GATE"
                    );
                }

                completed.add(DEPARTMENT);

                console.log(
                    "NATIVE_CUSTOMER_WRITE_AUTHORITY_VERIFIED="+DEPARTMENT
                );

                return {
                    code,
                    map:null
                };
            }

            const name = TARGETS.find(
                target => file.endsWith(ROOT+target)
            );

            if (!name) return null;

            let result = code;

            if (name === WRITE) {

                result = exact(
                    result,
                    "getOrigin() !== ORIGIN",
                    "!nativeCustomerWritePlatform()"
                );

                result = exact(
                    result,
                    "await fetchImpl(",
                    "await nativeCustomerWriteFetch("
                );

                result = exact(
                    result,
                    "window.location.origin !== ORIGIN",
                    "!nativeCustomerWritePlatform()"
                );

                result = exact(
                    result,
                    "await globalThis.fetch(",
                    "await nativeCustomerWriteFetch("
                );

            } else if (name === EDIT) {

                result = exact(
                    result,
                    "window.location.origin !== ORIGIN",
                    "!nativeCustomerWritePlatform()"
                );

                result = exact(
                    result,
                    "await fetchImpl(",
                    "await nativeCustomerWriteFetch("
                );

            } else if (name === MEDIA) {

                result = exact(
                    result,
                    "getOrigin() !== ORIGIN",
                    "!nativeCustomerWritePlatform()"
                );

                result = exact(
                    result,
                    "await fetchImpl(",
                    "await nativeCustomerWriteFetch("
                );
            }

            completed.add(name);

            console.log(
                "NATIVE_CUSTOMER_WRITE_TRANSFORM="+name
            );

            return {
                code:IMPORT+result,
                map:null
            };
        },

        buildEnd(error){

            if (error) return;

            for (const name of TARGETS){

                if (!completed.has(name))
                    this.error(
                        "NATIVE_CUSTOMER_WRITE_MISSING:"+name
                    );
            }

            console.log(
                "NATIVE_CUSTOMER_WRITE_TRANSFORMS=4/4"
            );
        }
    };
}