"use strict";

// PAISARULE D521 - Authenticated private original read.
// Read-only database transaction.
// No browser-supplied object key or storage credentials.

const {
    createLoanSessionAuthority
} = require("./paisaruleLoanSessionAuthority.D521.js");

const {
    createLoanDocumentOriginalReader
} = require("./paisaruleLoanDocumentOriginalReader.D521.cjs");

const {
    createLoanDraftDocumentRecovery
} = require("./paisaruleLoanDraftDocumentRecovery.D521.cjs");

function fail(code){
    const error = new Error(code);
    error.code = code;
    throw error;
}

function sameScope(a,b){

    return Boolean(
        a && b &&
        a.ownerId===b.ownerId &&
        a.businessId===b.businessId &&
        a.branchId===b.branchId
    );
}

function createLoanDocumentReadRuntime({
    pool,
    assertDatabaseIdentity,
    authorizeOperation,
    storage,
    policy,
    isReleased
}={}){

    if(
        typeof pool?.connect!=="function" ||
        typeof assertDatabaseIdentity!=="function" ||
        typeof authorizeOperation!=="function" ||
        typeof storage?.readOriginal!=="function" ||
        typeof isReleased!=="function"
    ){
        fail("DOCUMENT_READ_RUNTIME_DEPENDENCIES_REQUIRED");
    }

    if(
        !Number.isSafeInteger(policy?.maxFileBytes) ||
        policy.maxFileBytes<1 ||
        policy.maxFileBytes>8388608
    ){
        fail("DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const sizePolicy = Object.freeze({
        maxFileBytes:policy.maxFileBytes
    });

    const authority = createLoanSessionAuthority({

        assertDatabaseIdentity,

        async authorizeOperation(client,scope,operation){

            if(
                await isReleased()!==true ||
                operation!=="GET_LOAN_DETAILS" ||
                scope?.role!=="OWNER"
            ){
                return {
                    readAllowed:false,
                    writeAllowed:false
                };
            }

            const permission =
                await authorizeOperation(
                    client,scope,operation
                );

            return {
                readAllowed:
                    permission?.readAllowed===true,

                writeAllowed:false
            };
        }
    });

    async function ensureReleased(){

        if(await isReleased()!==true){
            fail("DOCUMENT_CLOUD_NOT_RELEASED");
        }
    }

    async function executeRead({
        authorization,
        input
    }={}, readMode){

        await ensureReleased();

        if(
            typeof authorization!=="string" ||
            !/^Bearer [a-f0-9]{64}$/.test(authorization)
        ){
            fail("LOAN_SESSION_REQUIRED");
        }

        const uuid =
            /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

        if(
            readMode!=="DOWNLOAD" &&
            readMode!=="RECOVERY" &&
            readMode!=="DRAFT_PREVIEW"
        ){
            fail("INVALID_DOCUMENT_READ_MODE");
        }

        const recovery=readMode==="RECOVERY";
        const draftPreview=readMode==="DRAFT_PREVIEW";

        const fields=recovery
            ?["draftId","customerId"]
            :draftPreview
                ?["draftId","customerId","mediaId"]
                :["loanId","customerId","mediaId"];

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==fields.length ||
            !fields.every(
                key=>Object.hasOwn(input,key)
            ) ||
            typeof input.customerId!=="string" ||
            !/^PAISA-CUS-(?!000000$)\d{6}$/.test(
                input.customerId
            )
        ){
            fail(recovery
                ?"INVALID_DRAFT_DOCUMENT_RECOVERY_INPUT"
                :"INVALID_DOCUMENT_READ_INPUT");
        }

        if(recovery){

            if(
                typeof input.draftId!=="string" ||
                !uuid.test(input.draftId)
            ){
                fail("INVALID_DRAFT_DOCUMENT_RECOVERY_INPUT");
            }

        }else{

            if(
                typeof input[
                    draftPreview?"draftId":"loanId"
                ]!=="string" ||
                !uuid.test(
                    input[draftPreview?"draftId":"loanId"]
                ) ||
                typeof input.mediaId!=="string" ||
                !uuid.test(input.mediaId)
            ){
                fail("INVALID_DOCUMENT_READ_INPUT");
            }
        }

        const request=Object.freeze(
            recovery
                ?{
                    draftId:input.draftId,
                    customerId:input.customerId
                }
                :{
                    [draftPreview?"draftId":"loanId"]:
                        input[draftPreview?"draftId":"loanId"],
                    customerId:input.customerId,
                    mediaId:input.mediaId
                }
        );

        const client = await pool.connect();

        let transactionOpen = false;
        let discard = false;

        try{

            await client.query("BEGIN READ ONLY");

            transactionOpen = true;

            await assertDatabaseIdentity(client);

            const verified =
                await authority.authenticateTransaction(
                    client,
                    authorization,
                    "GET_LOAN_DETAILS"
                );

            if(
                verified?.authenticated!==true ||
                verified?.authorized!==true ||
                verified.scope?.role!=="OWNER"
            ){
                fail("DOCUMENT_READ_AUTHORITY_REQUIRED");
            }

            const scope = Object.freeze({
                ...verified.scope
            });

            await client.query(`
                SELECT
                    set_config(
                        'paisarule.owner_id',$1,true
                    ),
                    set_config(
                        'paisarule.business_id',$2,true
                    ),
                    set_config(
                        'paisarule.branch_id',$3,true
                    )
            `,[
                scope.ownerId,
                scope.businessId,
                scope.branchId
            ]);

            async function verifyTransaction(
                actualClient,
                actualScope
            ){

                if(
                    !transactionOpen ||
                    actualClient!==client ||
                    !sameScope(actualScope,scope)
                ){
                    return false;
                }

                const identity = await client.query(`
                    SELECT
                        current_user AS role,
                        r.rolsuper,
                        r.rolbypassrls,

                        current_setting(
                            'transaction_read_only'
                        ) AS read_only,

                        current_setting(
                            'paisarule.owner_id',true
                        ) AS owner_id,

                        current_setting(
                            'paisarule.business_id',true
                        ) AS business_id,

                        current_setting(
                            'paisarule.branch_id',true
                        ) AS branch_id

                    FROM pg_roles r

                    WHERE r.rolname=current_user
                `);

                const row = identity.rows[0];

                return Boolean(
                    identity.rowCount===1 &&
                    row.role==="paisarule_api_login" &&
                    row.rolsuper===false &&
                    row.rolbypassrls===false &&
                    row.read_only==="on" &&
                    row.owner_id===scope.ownerId &&
                    row.business_id===scope.businessId &&
                    row.branch_id===scope.branchId
                );
            }

            let result;

            if(recovery){

                const reader=
                    createLoanDraftDocumentRecovery({
                        client,
                        scope,
                        policy:sizePolicy,
                        verifyTransaction,
                        isReleased
                    });

                result=await reader.recover(request);

            }else{

                const reader=
                    createLoanDocumentOriginalReader({
                        client,
                        scope,
                        storage,
                        policy:sizePolicy,
                        verifyTransaction,
                        isReleased
                    });

                result=draftPreview
                    ?await reader.readDraftOriginal(request)
                    :await reader.readOriginal(request);
            }

            const finalAuthority =
                await authority.authenticateTransaction(
                    client,
                    authorization,
                    "GET_LOAN_DETAILS",
                    scope
                );

            if(
                finalAuthority?.authenticated!==true ||
                finalAuthority?.authorized!==true ||
                finalAuthority.scope?.role!=="OWNER" ||
                !sameScope(finalAuthority.scope,scope)
            ){
                fail("DOCUMENT_FINAL_READ_AUTHORITY_DENIED");
            }

            if(
                await verifyTransaction(client,scope)!==true
            ){
                fail("DOCUMENT_READ_AUTHORITY_REQUIRED");
            }

            await ensureReleased();

            const committed =
                await client.query("COMMIT");

            if(committed.command!=="COMMIT"){
                discard=true;
                fail("DOCUMENT_READ_TRANSACTION_FAILED");
            }

            transactionOpen=false;

            await ensureReleased();

            return result;

        }catch(error){

            if(transactionOpen){

                try{
                    await client.query("ROLLBACK");
                }catch{
                    discard=true;
                }
            }

            throw error;

        }finally{

            client.release(discard);
        }
    }

    async function execute(request){

        return executeRead(
            request,
            "DOWNLOAD"
        );
    }

    async function recoverDraft(request){

        return executeRead(
            request,
            "RECOVERY"
        );
    }

    async function previewDraft(request){

        return executeRead(
            request,
            "DRAFT_PREVIEW"
        );
    }

    return Object.freeze({
        execute,
        recoverDraft,
        previewDraft
    });
}

module.exports = Object.freeze({
    createLoanDocumentReadRuntime
});