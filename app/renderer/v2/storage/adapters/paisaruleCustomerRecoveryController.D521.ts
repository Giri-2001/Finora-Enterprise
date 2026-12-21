import {
    cancelCloudCustomerDraft
} from "./paisaruleCloudCustomerWriteTransport.D521";
import {
    createCustomerWriteTransport
} from "./paisaruleCloudCustomerWriteTransport.D521";

type Transport = ReturnType<
    typeof createCustomerWriteTransport
>;

type Patch = Record<string,string>;

type Intent = Readonly<{

    requestId:string;

    draftId:string;

    revision:number;

}>;

type State =

    | "READY"
    | "DIRTY"
    | "SYNCING"
    | "SYNCED"
    | "RECOVERY_REQUIRED"
    | "SESSION_REQUIRED"
    | "CONFLICT"
    | "SAVING"
    | "COMMITTED"
    | "DISPOSED";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const CUSTOMER_ID =
    /^PAISA-CUS-(?!000000$)[0-9]{6}$/;

const FIELDS = new Set([

    "fullName",
    "mobileNumber",
    "whatsapp",
    "email",
    "dateOfBirth",
    "preferredLanguage",
    "fatherOrSpouseName",
    "occupation",
    "occupationOther",
    "monthlyIncome",
    "education",
    "maritalStatus",
    "workPlace",
    "experience",
    "spouseName",
    "numberOfFamilyMembers",
    "emergencyContactName",
    "emergencyContactMobile",
    "address",
    "currentAddress",
    "permanentAddress",
    "city",
    "district",
    "state",
    "pinCode",
    "aadhaar",
    "pan",
    "voterId",
    "drivingLicence",
    "nomineeCustomerId",
    "nomineeName",
    "nomineeRelationship",
    "nomineePhoneNumber",
    "photoMediaId"

]);

const encoder = new TextEncoder();

function byteLength(value:unknown):number {

    return encoder.encode(
        JSON.stringify(value)
    ).byteLength;
}

function validatePatch(value:Patch):Patch {

    if (

        !value ||
        typeof value !== "object" ||
        Array.isArray(value)

    ) {

        throw Error("INVALID_DRAFT_PATCH");
    }

    const output:Patch={};

    for (const [key,item] of Object.entries(value)) {

        if (

            !FIELDS.has(key) ||
            typeof item !== "string" ||
            /^(data:|blob:)/i.test(item)

        ) {

            throw Error("DRAFT_FIELD_NOT_ALLOWED");
        }

        if (

            key === "photoMediaId" &&
            item !== "" &&
            !UUID.test(item)

        ) {

            throw Error("INVALID_PHOTO_MEDIA_ID");
        }

        if (

            byteLength({[key]:item}) > 2048

        ) {

            throw Error("DRAFT_FIELD_TOO_LARGE");
        }

        output[key]=item;
    }

    return output;
}

function takePatch(
    pending:Patch
):Patch {

    const result:Patch={};

    for (const [key,value] of Object.entries(pending)) {

        const candidate={

            ...result,

            [key]:value

        };

        if (byteLength(candidate)>2048) {

            break;
        }

        result[key]=value;
    }

    if (

        Object.keys(pending).length>0 &&
        Object.keys(result).length===0

    ) {

        throw Error("DRAFT_PATCH_SPLIT_FAILED");
    }

    return result;
}

type Options = {

    transport:Transport;

    draftId:string;

    sessionBinding:string;

    initialRevision?:number;

    initialStep?:number;

    createRequestId?:()=>string;

    onState?:(state:State)=>void;

    scheduleAutosave?:boolean;

};

export function createCustomerRecoveryController({

    transport,

    draftId,

    sessionBinding,

    initialRevision=0,

    initialStep=1,

    createRequestId=()=>crypto.randomUUID(),

    onState=()=>{},

    scheduleAutosave=true

}:Options) {

    if (

        !UUID.test(draftId) ||

        !/^[a-f0-9]{64}$/.test(sessionBinding) ||

        !Number.isSafeInteger(initialRevision) ||

        initialRevision<0 ||

        !Number.isInteger(initialStep) ||

        initialStep<1 ||

        initialStep>3

    ) {

        throw Error("INVALID_RECOVERY_CONTEXT");
    }

    let state:State="READY";

    let revision=initialRevision;

    let currentStep=initialStep;

    let pending:Patch={};

    let uncertainPatch:{

        patch:Patch;

        revision:number;

        currentStep:number;

    } | null=null;

    let intent:Intent|null=null;

    let committedCustomerId:string|null=null;

    let disposed=false;

    let cancellationRequested=false;

    let cancelRevision:number|null=null;

    let cancellation:Promise<boolean>|null=null;

    let externalRevision:number|null=null;

    let flushing:Promise<boolean>|null=null;

    let saving:Promise<string|null>|null=null;

    let timer:ReturnType<typeof setTimeout>|null=null;

    let dirtySince:number|null=null;

    const RETRY_DELAYS = [

        2000,

        5000,

        10000,

        20000,

        30000

    ] as const;

    let retryIndex=0;

    let retryTimer:
        ReturnType<typeof setTimeout>|null=null;

    function clearRetryTimer() {

        if (retryTimer!==null) {

            clearTimeout(retryTimer);

            retryTimer=null;
        }
    }

    function canRetryDraft():boolean {

        return (

            !disposed &&
            !cancellationRequested &&
            externalRevision===null &&

            scheduleAutosave &&

            intent===null &&

            saving===null &&

            committedCustomerId===null &&

            state!=="CONFLICT" &&

            state!=="SESSION_REQUIRED" &&

            (

                uncertainPatch!==null ||

                Object.keys(pending).length>0

            )

        );
    }

    function scheduleRetry() {

        if (

            !canRetryDraft() ||

            retryTimer!==null

        ) {

            return;
        }

        const delay=RETRY_DELAYS[

            Math.min(

                retryIndex,

                RETRY_DELAYS.length-1

            )

        ];

        retryIndex=Math.min(

            retryIndex+1,

            RETRY_DELAYS.length-1

        );

        retryTimer=setTimeout(()=>{

            retryTimer=null;

            if (!canRetryDraft()) {

                return;
            }

            if (

                typeof navigator!=="undefined" &&

                navigator.onLine===false

            ) {

                scheduleRetry();

                return;
            }

            void flush().then(ok=>{

                if (!ok) {

                    scheduleRetry();
                }

            });

        },delay);
    }

    function handleReconnect() {

        if (!canRetryDraft()) {

            return;
        }

        clearRetryTimer();

        retryIndex=0;

        void flush().then(ok=>{

            if (!ok) {

                scheduleRetry();
            }

        });
    }

    if (

        scheduleAutosave &&

        typeof window!=="undefined"

    ) {

        window.addEventListener(

            "online",

            handleReconnect

        );
    }

    function changeState(next:State) {

        if (disposed && next!=="DISPOSED") {

            return;
        }

        state=next;

        if (next==="RECOVERY_REQUIRED") {

            scheduleRetry();

        } else if (

            next==="CONFLICT" ||

            next==="SESSION_REQUIRED" ||

            next==="COMMITTED" ||

            next==="DISPOSED"

        ) {

            clearRetryTimer();
        }

        try {

            onState(next);

        } catch {

            // UI callback cannot alter transaction outcome.
        }
    }

    function clearTimer() {

        if (timer!==null) {

            clearTimeout(timer);

            timer=null;
        }
    }

    function schedule() {

        clearTimer();

        if (externalRevision!==null) {

            return;
        }

        if (

            disposed ||
            cancellationRequested ||
            !scheduleAutosave ||

            intent!==null ||

            saving!==null ||

            uncertainPatch!==null ||

            state==="CONFLICT" ||

            state==="SESSION_REQUIRED" ||

            state==="RECOVERY_REQUIRED" ||

            Object.keys(pending).length===0

        ) {

            return;
        }

        if (dirtySince===null) {

            dirtySince=Date.now();
        }

        const remaining=Math.max(

            0,

            10000-(Date.now()-dirtySince)

        );

        timer=setTimeout(()=>{

            timer=null;

            void flush().catch(()=>{

                changeState("RECOVERY_REQUIRED");

            });

        },Math.min(2000,remaining));
    }

    function update(
        changes:Patch,
        step=currentStep
    ) {

        if (

            disposed ||
            cancellationRequested ||
            saving!==null ||
            intent!==null ||
            committedCustomerId!==null

        ) {

            throw Error("CUSTOMER_DRAFT_LOCKED");
        }

        if (

            !Number.isInteger(step) ||

            step<1 ||

            step>3

        ) {

            throw Error("INVALID_DRAFT_STEP");
        }

        const validated=validatePatch(changes);

        currentStep=step;

        pending={

            ...pending,

            ...validated

        };

        if (Object.keys(pending).length===0) {

            return;
        }

        if (

            state!=="CONFLICT" &&

            state!=="SESSION_REQUIRED" &&

            state!=="RECOVERY_REQUIRED"

        ) {

            changeState("DIRTY");
        }

        schedule();
    }

    function mergeUnconfirmed(patch:Patch) {

        // Latest typing wins over older sent values.

        pending={

            ...patch,

            ...pending

        };
    }

    function markFailure(
        status:number,
        error:unknown
    ) {

        if (

            status===401 ||
            status===403 ||
            error==="SESSION_INVALID" ||
            error==="SESSION_REQUIRED"

        ) {

            changeState("SESSION_REQUIRED");

        } else if (status===409) {

            changeState("CONFLICT");

        } else {

            changeState("RECOVERY_REQUIRED");
        }
    }

    async function reconcilePatch():Promise<boolean> {

        if (!uncertainPatch) {

            return true;
        }

        const sent=uncertainPatch;

        const result=await transport.recoverDraft(

            draftId,

            sessionBinding

        );

        if (

            result.httpStatus===404 &&

            sent.revision===0

        ) {

            mergeUnconfirmed(sent.patch);

            uncertainPatch=null;

            return true;
        }

        if (

            result.httpStatus!==200 ||

            result.data.success!==true ||

            result.data.status!=="DRAFT_RECOVERED"

        ) {

            markFailure(

                result.httpStatus,

                result.data.error

            );

            return false;
        }

        const serverRevision=result.data.revision;

        const serverData=result.data.data;

        if (

            typeof serverRevision!=="number" ||

            !Number.isSafeInteger(serverRevision) ||

            !serverData ||

            typeof serverData!=="object" ||

            Array.isArray(serverData)

        ) {

            changeState("RECOVERY_REQUIRED");

            return false;
        }

        if (serverRevision===sent.revision) {

            revision=serverRevision;

            mergeUnconfirmed(sent.patch);

            uncertainPatch=null;

            return true;
        }

        if (

            serverRevision===sent.revision+1 &&

            Object.entries(sent.patch).every(

                ([key,value])=>

                    (serverData as Patch)[key]===value

            ) &&

            result.data.currentStep===sent.currentStep

        ) {

            revision=serverRevision;

            uncertainPatch=null;

            return true;
        }

        // Never overwrite an unexpected cloud revision.

        changeState("CONFLICT");

        return false;
    }

    async function performFlush():Promise<boolean> {

        if (

            disposed ||

            committedCustomerId!==null ||

            intent!==null

        ) {

            return false;
        }

        clearTimer();

        if (state==="CONFLICT") {

            return false;
        }

        if (uncertainPatch) {

            if (!await reconcilePatch()) {

                return false;
            }
        }

        while (Object.keys(pending).length>0) {

            if (disposed) {

                return false;
            }

            const sent=takePatch(pending);

            const sentStep=currentStep;

            const sentRevision=revision;

            for (const key of Object.keys(sent)) {

                delete pending[key];
            }

            uncertainPatch={

                patch:sent,

                revision:sentRevision,

                currentStep:sentStep

            };

            changeState("SYNCING");

            const result=await transport.patchDraft(

                draftId,

                sentRevision,

                sentStep,

                sent,

                sessionBinding

            );

            if (

                result.httpStatus===200 &&

                result.data.success===true &&

                result.data.status==="DRAFT_SAVED" &&

                result.data.revision===sentRevision+1

            ) {

                revision=sentRevision+1;

                uncertainPatch=null;

                continue;
            }

            markFailure(

                result.httpStatus,

                result.data.error

            );

            return false;
        }

        dirtySince=null;

        clearRetryTimer();

        retryIndex=0;

        changeState("SYNCED");

        return true;
    }

    function flush():Promise<boolean> {

        if (externalRevision!==null) {

            return Promise.resolve(false);
        }

        if (flushing) {

            return flushing;
        }

        const operation=Promise.resolve()

            .then(performFlush)

            .catch(()=>{

                changeState("RECOVERY_REQUIRED");

                return false;

            });

        flushing=operation.finally(()=>{

            flushing=null;

            if (state==="RECOVERY_REQUIRED") {

                scheduleRetry();
            }

        });

        return flushing;
    }

    function acceptCommit(

        customerId:unknown

    ):string|null {

        if (

            typeof customerId!=="string" ||

            !CUSTOMER_ID.test(customerId)

        ) {

            changeState("RECOVERY_REQUIRED");

            return null;
        }

        committedCustomerId=customerId;

        pending={};

        uncertainPatch=null;

        clearTimer();

        changeState("COMMITTED");

        return customerId;
    }

    async function sendFinalIntent() {

        if (!intent || disposed) {

            return null;
        }

        changeState("SAVING");

        const result=await transport.save(

            intent,

            sessionBinding

        );

        if (

            result.httpStatus===200 &&

            result.data.success===true &&

            result.data.status==="COMMITTED" &&

            result.data.requestId===intent.requestId

        ) {

            return acceptCommit(

                result.data.customerId

            );
        }

        markFailure(

            result.httpStatus,

            result.data.error

        );

        // Intent stays frozen until the outcome is known.

        return null;
    }

    async function reconcileFinal():Promise<string|null> {

        if (!intent || disposed) {

            return null;
        }

        const result=await transport.recoverDraft(

            draftId,

            sessionBinding

        );

        if (

            result.httpStatus===200 &&

            result.data.success===true &&

            result.data.status==="COMMITTED"

        ) {

            return acceptCommit(

                result.data.customerId

            );
        }

        if (

            result.httpStatus===200 &&

            result.data.success===true &&

            result.data.status==="DRAFT_RECOVERED" &&

            result.data.revision===intent.revision

        ) {

            // Reuse the original immutable request.

            return sendFinalIntent();
        }

        markFailure(

            result.httpStatus,

            result.data.error

        );

        return null;
    }

    async function performSave():Promise<string|null> {

        if (disposed) {

            throw Error("CUSTOMER_CONTROLLER_DISPOSED");
        }

        if (committedCustomerId) {

            return committedCustomerId;
        }

        clearTimer();

        clearRetryTimer();

        if (intent) {

            return reconcileFinal();
        }

        if (!await flush()) {

            return null;
        }

        if (disposed || revision<1) {

            return null;
        }

        const requestId=createRequestId();

        if (!UUID.test(requestId)) {

            throw Error("INVALID_SAVE_REQUEST_ID");
        }

        intent=Object.freeze({

            requestId,

            draftId,

            revision

        });

        return sendFinalIntent();
    }

    function save():Promise<string|null> {

        if (cancellationRequested) {
            return Promise.resolve(null);
        }

        if (externalRevision!==null) {

            return Promise.resolve(null);
        }

        if (saving) {

            return saving;
        }

        const operation=Promise.resolve()

            .then(performSave)

            .catch(()=>{

                changeState("RECOVERY_REQUIRED");

                return null;

            });

        saving=operation.finally(()=>{

            saving=null;

            if (state==="RECOVERY_REQUIRED") {

                scheduleRetry();
            }

        });

        return saving;
    }

    function beginExternalDraftRevision(
        expectedDraftId:string,
        expectedRevision:number
    ):void {

        if (
            disposed ||
            externalRevision!==null ||
            flushing!==null ||
            saving!==null ||
            uncertainPatch!==null ||
            intent!==null ||
            committedCustomerId!==null ||
            state!=="SYNCED" ||
            Object.keys(pending).length!==0
        ) {

            throw Error(
                "EXTERNAL_DRAFT_OPERATION_NOT_IDLE"
            );
        }

        if (
            expectedDraftId!==draftId ||
            !Number.isSafeInteger(expectedRevision) ||
            expectedRevision<1 ||
            revision!==expectedRevision
        ) {

            throw Error(
                "EXTERNAL_DRAFT_OPERATION_CONFLICT"
            );
        }

        externalRevision=expectedRevision;

        clearTimer();

        clearRetryTimer();
    }

    function adoptVerifiedExternalDraftRevision(
        expectedDraftId:string,
        previousRevision:number,
        nextRevision:number
    ):void {

        if (
            disposed ||
            externalRevision===null ||
            flushing!==null ||
            saving!==null ||
            uncertainPatch!==null ||
            intent!==null ||
            committedCustomerId!==null ||
            (
                state!=="SYNCED" &&
                state!=="DIRTY"
            ) ||
            Object.hasOwn(pending,"photoMediaId")
        ) {

            throw Error(
                "EXTERNAL_DRAFT_REVISION_NOT_IDLE"
            );
        }

        if (
            expectedDraftId!==draftId ||
            !Number.isSafeInteger(previousRevision) ||
            !Number.isSafeInteger(nextRevision) ||
            previousRevision<1 ||
            revision!==previousRevision ||
            externalRevision!==previousRevision ||
            nextRevision!==previousRevision+1
        ) {

            throw Error(
                "EXTERNAL_DRAFT_REVISION_CONFLICT"
            );
        }

        // The caller must first verify the authenticated
        // atomic media replacement response.
        // Never guess a revision after network failure.

        revision=nextRevision;

        externalRevision=null;

        if (Object.keys(pending).length>0) {

            changeState("DIRTY");

            schedule();

        } else {

            changeState("SYNCED");
        }
    }

    function snapshot() {

        return Object.freeze({

            state,

            draftId,

            revision,

            pendingFields:

                Object.keys(pending).length,

            uncertainPatch:

                uncertainPatch!==null,

            requestId:

                intent?.requestId ?? null,

            customerId:

                committedCustomerId

        });
    }

    async function performCancel():Promise<boolean> {

        if (
            disposed ||
            saving!==null ||
            intent!==null ||
            committedCustomerId!==null ||
            externalRevision!==null
        ) {
            return false;
        }

        cancellationRequested=true;

        clearTimer();
        clearRetryTimer();

        if (cancelRevision===null) {

            // Discard unsent fields.
            // Never create a new draft just to cancel it.
            pending={};

            // Allow a previously dispatched write to settle.
            if (flushing) {
                await flushing;
            }

            if (
                disposed ||
                saving!==null ||
                intent!==null ||
                committedCustomerId!==null ||
                externalRevision!==null
            ) {
                return false;
            }

            // Reconcile an uncertain autosave before
            // deciding which revision can be cancelled.
            if (uncertainPatch) {

                if (!(await reconcilePatch())) {
                    return false;
                }

                pending={};
            }

            if (revision===0) {

                dispose();

                return true;
            }

            cancelRevision=revision;
        }

        // Preserve the same cancellation revision if
        // the server committed but the response was lost.

        const confirmed=await cancelCloudCustomerDraft(
            draftId,
            cancelRevision,
            sessionBinding
        );

        if (!confirmed) {
            return false;
        }

        dispose();

        return true;
    }

    function cancel():Promise<boolean> {

        if (cancellation) {
            return cancellation;
        }

        cancellation=performCancel()
            .catch(()=>false)
            .finally(()=>{
                cancellation=null;
            });

        return cancellation;
    }

    function dispose() {

        disposed=true;

        externalRevision=null;

        clearTimer();

        clearRetryTimer();

        if (

            scheduleAutosave &&

            typeof window!=="undefined"

        ) {

            window.removeEventListener(

                "online",

                handleReconnect

            );
        }

        pending={};

        uncertainPatch=null;

        intent=null;

        changeState("DISPOSED");
    }

    return Object.freeze({

        update,

        flush,

        save,

        snapshot,

        beginExternalDraftRevision,

        adoptVerifiedExternalDraftRevision,

        cancel,

        dispose

    });
}