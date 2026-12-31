"use strict";

// PAISARULE D521 - TASK H
//
// Internal Cloud Loan Draft repository.
//
// This module does not authenticate HTTP requests.
// The caller must supply a server-verified owner scope
// and an existing transaction-bound PostgreSQL client.
//
// No direct endpoint, deployment or production activation.

const {
    randomUUID
}=require("node:crypto");

const UUID=
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MODES=new Set([
    "STANDARD",
    "GOLD"
]);

function fail(code){

    const error=new Error(code);

    error.code=code;

    throw error;
}

function validUuid(value){

    return typeof value==="string" &&
        UUID.test(value);
}

function verifyScope(scope){

    if(
        !scope ||
        !validUuid(scope.ownerId) ||
        !validUuid(scope.businessId) ||
        !validUuid(scope.branchId)
    ){
        fail("VERIFIED_LOAN_SCOPE_REQUIRED");
    }

    return [
        scope.ownerId.toLowerCase(),
        scope.businessId.toLowerCase(),
        scope.branchId.toLowerCase()
    ];
}

function verifyDraftId(value){

    if(!validUuid(value)){
        fail("INVALID_LOAN_DRAFT_ID");
    }

    return value.toLowerCase();
}

function verifyStep(value){

    if(
        !Number.isInteger(value) ||
        value<1 ||
        value>6
    ){
        fail("INVALID_LOAN_DRAFT_STEP");
    }

    return value;
}

function verifyRevision(value){

    if(
        !Number.isSafeInteger(value) ||
        value<1
    ){
        fail("INVALID_LOAN_DRAFT_REVISION");
    }

    return value;
}

function verifyMode(value){

    if(!MODES.has(value)){
        fail("INVALID_LOAN_DRAFT_MODE");
    }

    return value;
}

function serializePayload(value){

    if(
        !value ||
        typeof value!=="object" ||
        Array.isArray(value)
    ){
        fail("INVALID_LOAN_DRAFT_PAYLOAD");
    }

    let serialized;

    try{
        serialized=JSON.stringify(value);
    }catch{
        fail("LOAN_DRAFT_SERIALIZATION_FAILED");
    }

    if(
        typeof serialized!=="string" ||
        !serialized.startsWith("{")
    ){
        fail("INVALID_LOAN_DRAFT_PAYLOAD");
    }

    // Provisional JSON metadata limit.
    // Original document binaries belong in private R2.

    if(Buffer.byteLength(serialized,"utf8")>2097152){
        fail("LOAN_DRAFT_PAYLOAD_TOO_LARGE");
    }

    return serialized;
}

const RETURNING=`
    draft_id,
    mode,
    current_step,
    status,
    draft_payload,
    revision,
    created_at,
    updated_at
`;

function mapDraft(row){

    const revision=Number(row.revision);

    if(
        !Number.isSafeInteger(revision) ||
        revision<1
    ){
        fail("INVALID_STORED_DRAFT_REVISION");
    }

    return {
        draftId:row.draft_id,
        mode:row.mode,
        currentStep:row.current_step,
        status:row.status,
        payload:row.draft_payload,
        revision,
        createdAt:row.created_at,
        updatedAt:row.updated_at
    };
}

/**
 * PAISARULE TASK4 T4R19-G2D-R1
 * Transaction-bound Gold draft integrity.
 * No final financial commit authority.
 */
function validateGoldDraftTransition(
    previous,
    nextStep,
    nextPayload
){
    if(previous.mode!=="GOLD"){
        return;
    }

    const oldStep=previous.current_step;
    const oldPayload=previous.draft_payload;

    if(
        !Number.isInteger(oldStep) ||
        oldStep<1 ||
        oldStep>6 ||
        !oldPayload ||
        typeof oldPayload!=="object" ||
        Array.isArray(oldPayload)
    ){
        fail("INVALID_STORED_GOLD_DRAFT");
    }

    if(oldStep===1 && nextStep===1){
        return;
    }

    if(nextStep<2 || nextStep>oldStep+1){
        fail("GOLD_DRAFT_STEP_TRANSITION_DENIED");
    }

    const gold=oldPayload.goldStepOneDraft;
    const nextGold=nextPayload.goldStepOneDraft;
    const customerId=oldPayload.customerId;

    if(
        !gold ||
        typeof gold!=="object" ||
        Array.isArray(gold) ||
        !nextGold ||
        typeof nextGold!=="object" ||
        Array.isArray(nextGold) ||
        typeof customerId!=="string" ||
        !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId) ||
        gold.selectedCustomerId!==customerId ||
        nextPayload.customerId!==customerId ||
        nextGold.selectedCustomerId!==customerId
    ){
        fail("GOLD_DRAFT_CUSTOMER_MISMATCH");
    }

    const {isDeepStrictEqual}=require("node:util");

    if(!isDeepStrictEqual(gold,nextGold)){
        fail("GOLD_STEP_ONE_SNAPSHOT_CHANGED");
    }

    function positiveAmount(value){
        if(
            typeof value!=="number" &&
            typeof value!=="string"
        ){
            return false;
        }

        if(
            typeof value==="string" &&
            !/^\d+(?:\.\d{1,2})?$/.test(value)
        ){
            return false;
        }

        const amount=Number(value);

        return Number.isFinite(amount) &&
            amount>0 &&
            Number.isSafeInteger(
                Math.round(amount*100)
            );
    }

    if(!positiveAmount(gold.sanctionedAmount)){
        fail("INVALID_GOLD_SANCTIONED_AMOUNT");
    }

    // PAISARULE T4R19-G3I SERVER REQUESTED LIMIT
    if(!positiveAmount(gold.requestedAmount)){
        fail("INVALID_GOLD_REQUESTED_AMOUNT");
    }

    if(Number(gold.sanctionedAmount)>Number(gold.requestedAmount)){
        fail("GOLD_SANCTION_EXCEEDS_REQUESTED_AMOUNT");
    }

    // PAISARULE T4R19-G3I SERVER ELIGIBLE LIMIT BEGIN

    function roundGoldServer(value,decimals){
        if(!Number.isFinite(value) || value<0){
            fail("INVALID_GOLD_VALUATION_ARITHMETIC");
        }

        const factor=10**decimals;

        const units=Math.round(
            (value+Number.EPSILON)*factor
        );

        if(!Number.isSafeInteger(units)){
            fail("INVALID_GOLD_VALUATION_ARITHMETIC");
        }

        return units/factor;
    }

    function goldNumber(value){
        if(
            typeof value!=="number" ||
            !Number.isFinite(value) ||
            value<0
        ){
            fail("INVALID_GOLD_VALUATION_INPUT");
        }

        return value;
    }

    function calculateGoldEligibleFromDraft(snapshot){
        if(
            !Array.isArray(snapshot.items) ||
            snapshot.items.length===0
        ){
            fail("INVALID_GOLD_VALUATION_ITEMS");
        }

        const ltv=goldNumber(snapshot.maxLtvPercentage);

        if(ltv<=0 || ltv>100){
            fail("INVALID_GOLD_VALUATION_LTV");
        }

        const ids=new Set();

        let totalAssessed=0;

        for(const item of snapshot.items){
            if(
                !item ||
                typeof item!=="object" ||
                Array.isArray(item) ||
                typeof item.id!=="string" ||
                item.id.trim().length===0
            ){
                fail("INVALID_GOLD_VALUATION_ITEM");
            }

            if(ids.has(item.id)){
                fail("DUPLICATE_GOLD_VALUATION_ITEM");
            }

            ids.add(item.id);

            if(
                !Number.isSafeInteger(item.quantity) ||
                item.quantity<1
            ){
                fail("INVALID_GOLD_VALUATION_QUANTITY");
            }

            const gross=goldNumber(
                item.grossWeightGrams
            );

            const stone=goldNumber(
                item.stoneWeightGrams
            );

            const other=goldNumber(
                item.otherDeductionWeightGrams
            );

            const karat=goldNumber(
                item.purityKarat
            );

            const rate=goldNumber(
                item.marketRatePerGram
            );

            if(
                gross<=0 ||
                karat<=0 ||
                karat>24 ||
                rate<=0
            ){
                fail("INVALID_GOLD_VALUATION_INPUT");
            }

            if(
                roundGoldServer(stone+other,3)>
                roundGoldServer(gross,3)
            ){
                fail("INVALID_GOLD_VALUATION_DEDUCTIONS");
            }

            const net=roundGoldServer(
                Math.max(0,gross-stone-other),
                3
            );

            const purityPercentage=roundGoldServer(
                (karat/24)*100,
                4
            );

            const fine=roundGoldServer(
                net*(purityPercentage/100),
                3
            );

            const assessed=roundGoldServer(
                fine*rate,
                2
            );

            // Preserve original quantity semantics:
            // weights are already item-row total weights.
            // Do not multiply assessed value by quantity.

            totalAssessed+=assessed;

            roundGoldServer(totalAssessed,2);
        }

        const totalValue=roundGoldServer(
            totalAssessed,
            2
        );

        return roundGoldServer(
            totalValue*(ltv/100),
            2
        );
    }

    const eligibleAmount=calculateGoldEligibleFromDraft(gold);

    if(Number(gold.sanctionedAmount)>eligibleAmount){
        fail("GOLD_SANCTION_EXCEEDS_ELIGIBLE_AMOUNT");
    }

    // PAISARULE T4R19-G3I SERVER ELIGIBLE LIMIT END

    if(
        Object.hasOwn(nextPayload,"loanAmount") &&
        (
            !positiveAmount(nextPayload.loanAmount) ||
            Number(nextPayload.loanAmount)!==
                Number(gold.sanctionedAmount)
        )
    ){
        fail("GOLD_SANCTIONED_AMOUNT_MISMATCH");
    }

    if(!isDeepStrictEqual(
        oldPayload.documents,
        nextPayload.documents
    )){
        fail("GOLD_DOCUMENT_MANIFEST_CHANGED");
    }

    for(const key of [
        "rejection",
        "rejectionReason",
        "loanId",
        "committedAt"
    ]){
        if(Object.hasOwn(nextPayload,key)){
            fail("GOLD_TERMINAL_METADATA_DENIED");
        }
    }
}

/**
 * PAISARULE T4R19-G3I FINAL FINANCIAL GUARD
 *
 * Requires a locked, ready Gold draft.
 * Reuses existing server Strict Limit valuation.
 * Does not perform a financial commit.
 * Does not authorize Gold final commit activation.
 */
function validateGoldFinalFinancialGuard(
    lockedDraft,
    finalLoanAmount
){
    if(
        !lockedDraft ||
        typeof lockedDraft!=="object" ||
        Array.isArray(lockedDraft) ||
        lockedDraft.mode!=="GOLD" ||
        lockedDraft.status!=="UNFINISHED" ||
        lockedDraft.current_step!==6
    ){
        fail("GOLD_FINAL_DRAFT_NOT_READY");
    }

    const payload=lockedDraft.draft_payload;

    if(
        !payload ||
        typeof payload!=="object" ||
        Array.isArray(payload)
    ){
        fail("GOLD_FINAL_DRAFT_PAYLOAD_INVALID");
    }

    // Preserve and validate the locked draft's existing
    // financial amount before validating the final amount.

    validateGoldDraftTransition(
        lockedDraft,
        6,
        payload
    );

    // Explicit final amount must match sanctioned amount
    // and satisfy both server strict lending limits.

    validateGoldDraftTransition(
        lockedDraft,
        6,
        {
            ...payload,
            loanAmount:finalLoanAmount
        }
    );
}


function createLoanDraftRepository(client,scope){

    if(
        !client ||
        typeof client.query!=="function"
    ){
        fail("TRANSACTION_CLIENT_REQUIRED");
    }

    const keys=verifyScope(scope);

    async function verifyTransactionScope(){

        const result=await client.query(`
            SELECT
                current_setting(
                    'paisarule.owner_id',true
                ) AS owner_id,
                current_setting(
                    'paisarule.business_id',true
                ) AS business_id,
                current_setting(
                    'paisarule.branch_id',true
                ) AS branch_id
        `);

        const row=result.rows[0];

        if(
            !row ||
            row.owner_id!==keys[0] ||
            row.business_id!==keys[1] ||
            row.branch_id!==keys[2]
        ){
            fail("LOAN_TRANSACTION_SCOPE_MISMATCH");
        }
    }

    async function create(input){

        if(!input){
            fail("LOAN_DRAFT_INPUT_REQUIRED");
        }

        const mode=verifyMode(input.mode);

        const currentStep=verifyStep(
            input.currentStep
        );

        const payload=serializePayload(
            input.payload
        );

        const draftId=randomUUID();

        await verifyTransactionScope();

        const result=await client.query(`
            INSERT INTO public.paisarule_loan_drafts (
                owner_id,
                business_id,
                branch_id,
                draft_id,
                mode,
                current_step,
                draft_payload
            ) VALUES (
                $1,$2,$3,$4,$5,$6,$7::jsonb
            )
            RETURNING ${RETURNING}
        `,[
            ...keys,
            draftId,
            mode,
            currentStep,
            payload
        ]);

        if(result.rows.length!==1){
            fail("LOAN_DRAFT_CREATE_FAILED");
        }

        return mapDraft(result.rows[0]);
    }

    async function save(input){

        if(!input){
            fail("LOAN_DRAFT_INPUT_REQUIRED");
        }

        const draftId=verifyDraftId(
            input.draftId
        );

        const revision=verifyRevision(
            input.expectedRevision
        );

        const currentStep=verifyStep(
            input.currentStep
        );

        const payload=serializePayload(
            input.payload
        );

        await verifyTransactionScope();

        const locked=await client.query(`
            SELECT owner_id, business_id, branch_id, ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND revision=$5
              AND status='UNFINISHED'
            FOR UPDATE
        `,[...keys,draftId,revision]);

        if(locked.rows.length!==1){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        validateGoldDraftTransition(
            locked.rows[0],
            currentStep,
            JSON.parse(payload)
        );


        // HF1: Atomic verified document reassociation.
        // Existing caller retains transaction ownership.

        const previousCustomerId =
            locked.rows[0].draft_payload?.customerId ?? null;

        const nextCustomerId =
            JSON.parse(payload)?.customerId ?? null;

        if (
            locked.rows[0].mode === "STANDARD" &&
            previousCustomerId !== nextCustomerId
        ) {
            const {
                reassociateDraftDocuments
            } = require(
                "./paisaruleLoanDraftDocumentReassociation.HF1.cjs"
            );

            const {
                resolveLoanCustomer
            } = require(
                "./paisaruleLoanCustomerAdapter.D521.cjs"
            );

            const {
                mapDocumentRow
            } = require(
                "./paisaruleLoanDocumentRowMapper.D521.js"
            );

            const transitionScope = Object.freeze({
                ownerId: keys[0],
                businessId: keys[1],
                branchId: keys[2]
            });

            await reassociateDraftDocuments({
                client,
                scope: transitionScope,
                lockedDraft: locked.rows[0],
                nextCustomerId,
                verifyTransactionScope,

                async resolveActiveCustomer({
                    client: actualClient,
                    scope: actualScope,
                    customerId
                }) {
                    if (
                        actualClient !== client ||
                        actualScope.ownerId !== keys[0] ||
                        actualScope.businessId !== keys[1] ||
                        actualScope.branchId !== keys[2]
                    ) {
                        fail("LOAN_TRANSACTION_SCOPE_MISMATCH");
                    }

                    await verifyTransactionScope();

                    const found = await client.query(`
                        SELECT
                            owner_id,
                            business_id,
                            branch_id,
                            customer_id,
                            profile
                        FROM public.paisarule_customers
                        WHERE owner_id=$1
                          AND business_id=$2
                          AND branch_id=$3
                          AND customer_id=$4
                        FOR SHARE
                    `,[...keys,customerId]);

                    if (found.rowCount !== 1) {
                        return null;
                    }

                    const row = found.rows[0];

                    if (
                        row.owner_id !== keys[0] ||
                        row.business_id !== keys[1] ||
                        row.branch_id !== keys[2] ||
                        row.customer_id !== customerId
                    ) {
                        fail("DOCUMENT_CUSTOMER_SCOPE_MISMATCH");
                    }

                    const customer =
                        resolveLoanCustomer(row.profile);

                    if (customer.customerId !== customerId) {
                        fail("DOCUMENT_CUSTOMER_SCOPE_MISMATCH");
                    }

                    return Object.freeze({
                        ...transitionScope,
                        customerId: customer.customerId,
                        active: true
                    });
                },

                mapDocumentRow(row) {
                    return mapDocumentRow(
                        row,
                        transitionScope,
                        { maxFileBytes: 8388608 }
                    );
                }
            });
        }

        const result=await client.query(`
            UPDATE public.paisarule_loan_drafts
            SET current_step=$6,
                draft_payload=$7::jsonb,
                revision=revision+1
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND revision=$5
              AND status='UNFINISHED'
            RETURNING ${RETURNING}
        `,[
            ...keys,
            draftId,
            revision,
            currentStep,
            payload
        ]);

        if(result.rows.length!==1){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        return mapDraft(result.rows[0]);
    }

    // T150: Internal transaction-bound document removal.
    // Caller must rollback the entire transaction on failure.

    async function removeDocument(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==4 ||
            !["draftId","customerId","mediaId","expectedRevision"]
                .every(key=>Object.hasOwn(input,key))
        ){
            fail("INVALID_DOCUMENT_REMOVE_INPUT");
        }

        const draftId=verifyDraftId(input.draftId);

        const mediaId=verifyDraftId(input.mediaId);

        const revision=verifyRevision(
            input.expectedRevision
        );

        const customerId=input.customerId;

        if(
            typeof customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId)
        ){
            fail("INVALID_DOCUMENT_REMOVE_CUSTOMER");
        }

        await verifyTransactionScope();

        // Lock the parent draft before its document.
        // Use the same parent-first lock ordering as approval.

        const locked=await client.query(`
            SELECT ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND status='UNFINISHED'
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$5
            FOR UPDATE
        `,[...keys,draftId,customerId]);

        if(locked.rowCount!==1){
            fail("DOCUMENT_REMOVE_DRAFT_NOT_AVAILABLE");
        }

        const draft=mapDraft(locked.rows[0]);

        if(draft.revision!==revision){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        const manifest=draft.payload.documents;

        if(!Array.isArray(manifest)){
            fail("INVALID_DOCUMENT_REMOVE_MANIFEST");
        }

        const seen=new Set();

        for(const item of manifest){

            if(
                !item ||
                typeof item!=="object" ||
                !validUuid(item.mediaId) ||
                seen.has(item.mediaId)
            ){
                fail("INVALID_DOCUMENT_REMOVE_MANIFEST");
            }

            seen.add(item.mediaId);
        }

        // Explicit removal only. Never infer removal from
        // an omitted document in an ordinary Save Draft.

        if(!seen.has(mediaId)){
            fail("DOCUMENT_REMOVE_MANIFEST_MISMATCH");
        }

        const remaining=manifest.filter(
            item=>item.mediaId!==mediaId
        );

        if(remaining.length!==manifest.length-1){
            fail("DOCUMENT_REMOVE_MANIFEST_MISMATCH");
        }

        const document=await client.query(`
            SELECT media_id,revision,status
            FROM public.paisarule_loan_documents
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND customer_id=$5
              AND media_id=$6
              AND loan_id IS NULL
              AND request_id IS NOT NULL
              AND status='VERIFIED'
              AND reconciliation_required=FALSE
              AND verified_at IS NOT NULL
              AND stored_bytes=original_bytes
              AND stored_sha256=original_sha256
            FOR UPDATE
        `,[...keys,draftId,customerId,mediaId]);

        if(document.rowCount!==1){
            fail("DOCUMENT_REMOVE_NOT_AVAILABLE");
        }

        const documentRevision=verifyRevision(
            Number(document.rows[0].revision)
        );

        // Preserve original metadata and R2 object.
        // Clear active verification fields to comply
        // with the existing non-VERIFIED constraint.

        const removed=await client.query(`
            UPDATE public.paisarule_loan_documents
            SET status='ABORTED',
                verified_at=NULL,
                stored_bytes=NULL,
                stored_sha256=NULL,
                revision=revision+1,
                updated_at=NOW()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND customer_id=$5
              AND media_id=$6
              AND revision=$7
              AND status='VERIFIED'
              AND loan_id IS NULL
              AND reconciliation_required=FALSE
            RETURNING media_id,status,revision
        `,[
            ...keys,
            draftId,
            customerId,
            mediaId,
            documentRevision
        ]);

        if(
            removed.rowCount!==1 ||
            removed.rows[0].media_id!==mediaId ||
            removed.rows[0].status!=="ABORTED" ||
            Number(removed.rows[0].revision)
                !==documentRevision+1
        ){
            fail("DOCUMENT_REMOVE_UPDATE_FAILED");
        }

        // Save the manifest in the same transaction.
        // The ordinary draft save engine remains unchanged.

        const next=await save({
            draftId,
            expectedRevision:revision,
            currentStep:draft.currentStep,
            payload:{
                ...draft.payload,
                documents:remaining
            }
        });

        if(
            next.draftId!==draftId ||
            next.revision!==revision+1 ||
            next.status!=="UNFINISHED" ||
            next.payload.customerId!==customerId ||
            !Array.isArray(next.payload.documents) ||
            next.payload.documents.length!==remaining.length ||
            next.payload.documents.some(
                item=>item.mediaId===mediaId
            )
        ){
            fail("DOCUMENT_REMOVE_CONFIRMATION_MISMATCH");
        }

        return next;
    }

    // T150: Transaction-bound rejection.
    // Preserve the application snapshot and documents.
    // Caller owns authentication and transaction commit.

    async function rejectDraft(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==5 ||
            ![
                "draftId",
                "customerId",
                "expectedRevision",
                "requestId",
                "rejectionReason"
            ].every(key=>Object.hasOwn(input,key))
        ){
            fail("INVALID_LOAN_REJECT_INPUT");
        }

        const draftId=verifyDraftId(
            input.draftId
        );

        const requestId=verifyDraftId(
            input.requestId
        );

        const revision=verifyRevision(
            input.expectedRevision
        );

        const customerId=input.customerId;

        if(
            typeof customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId)
        ){
            fail("INVALID_LOAN_REJECT_CUSTOMER");
        }

        if(typeof input.rejectionReason!=="string"){
            fail("INVALID_LOAN_REJECTION_REASON");
        }

        const rejectionReason=
            input.rejectionReason.trim();

        if(
            rejectionReason.length===0 ||
            rejectionReason.length>1000 ||
            rejectionReason.includes("\u0000")
        ){
            fail("INVALID_LOAN_REJECTION_REASON");
        }

        await verifyTransactionScope();

        // Parent-first lock ordering prevents competing
        // draft terminal transitions on the same row.

        const locked=await client.query(`
            SELECT ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$5
              AND status IN ('UNFINISHED','REJECTED')
            FOR UPDATE
        `,[
            ...keys,
            draftId,
            customerId
        ]);

        if(locked.rowCount!==1){
            fail("LOAN_REJECT_DRAFT_NOT_AVAILABLE");
        }

        const draft=mapDraft(locked.rows[0]);

        if(
            !draft.payload ||
            typeof draft.payload!=="object" ||
            Array.isArray(draft.payload) ||
            draft.payload.customerId!==customerId
        ){
            fail("INVALID_LOAN_REJECT_SNAPSHOT");
        }

        // An exact retry returns the original confirmation.
        // No additional revision or business write.

        if(draft.status==="REJECTED"){

            const previous=draft.payload.rejection;

            if(
                !previous ||
                previous.requestId!==requestId ||
                previous.originalRevision!==revision ||
                previous.reason!==rejectionReason ||
                draft.revision!==revision+1
            ){
                fail("LOAN_REJECT_ALREADY_COMPLETED");
            }

            return draft;
        }

        if(
            draft.status!=="UNFINISHED" ||
            draft.revision!==revision
        ){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        if(revision>=Number.MAX_SAFE_INTEGER){
            fail("INVALID_LOAN_DRAFT_REVISION");
        }

        if(
            Object.hasOwn(draft.payload,"rejection") ||
            Object.hasOwn(draft.payload,"rejectionReason")
        ){
            fail("LOAN_REJECT_METADATA_CONFLICT");
        }

        // Keep all existing application fields.
        // Rejection metadata is server-controlled.

        const nextPayload={
            ...draft.payload,
            rejectionReason,
            rejection:{
                requestId,
                originalRevision:revision,
                reason:rejectionReason
            }
        };

        const serialized=serializePayload(
            nextPayload
        );

        const result=await client.query(`
            UPDATE public.paisarule_loan_drafts
            SET status='REJECTED',
                draft_payload=$6::jsonb,
                revision=revision+1,
                updated_at=NOW()
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND revision=$5
              AND status='UNFINISHED'
              AND mode='STANDARD'
              AND draft_payload->>'customerId'=$7
            RETURNING ${RETURNING}
        `,[
            ...keys,
            draftId,
            revision,
            serialized,
            customerId
        ]);

        if(result.rowCount!==1){
            fail("LOAN_DRAFT_SAVE_CONFLICT");
        }

        const confirmed=mapDraft(
            result.rows[0]
        );

        if(
            confirmed.draftId!==draftId ||
            confirmed.status!=="REJECTED" ||
            confirmed.revision!==revision+1 ||
            confirmed.currentStep!==draft.currentStep ||
            confirmed.payload?.customerId!==customerId ||
            confirmed.payload?.rejectionReason!==rejectionReason ||
            confirmed.payload?.rejection?.requestId!==requestId ||
            confirmed.payload?.rejection?.originalRevision!==revision ||
            confirmed.payload?.rejection?.reason!==rejectionReason
        ){
            fail("LOAN_REJECT_CONFIRMATION_MISMATCH");
        }

        return confirmed;
    }

    async function get(draftId){

        draftId=verifyDraftId(draftId);

        await verifyTransactionScope();

        const result=await client.query(`
            SELECT ${RETURNING}
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND draft_id=$4
              AND status='UNFINISHED'
        `,[
            ...keys,
            draftId
        ]);

        if(result.rows.length===0){
            return null;
        }

        if(result.rows.length!==1){
            fail("LOAN_DRAFT_IDENTITY_CONFLICT");
        }

        return mapDraft(result.rows[0]);
    }

    async function listUnfinished(){

        await verifyTransactionScope();

        const result=await client.query(`
            SELECT
                draft_id,
                mode,
                current_step,
                status,
                revision,
                created_at,
                updated_at
            FROM public.paisarule_loan_drafts
            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND status='UNFINISHED'
            ORDER BY updated_at DESC,draft_id
        `,keys);

        return result.rows.map(row=>{

            const draft=mapDraft(row);

            delete draft.payload;

            return draft;
        });
    }

    return Object.freeze({
        create,
        save,
        get,
        listUnfinished,
        removeDocument,
        rejectDraft
    });
}

module.exports=Object.freeze({
    validateGoldFinalFinancialGuard,
    createLoanDraftRepository
});