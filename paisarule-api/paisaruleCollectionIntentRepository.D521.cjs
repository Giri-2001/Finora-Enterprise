"use strict";

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function check(value,code){

    if(!value){

        const error=new Error(code);

        error.code=code;

        throw error;
    }
}

function createCollectionIntentRepository({

    client,

    scope,

    validateSaveInput,

    requestHash,

    authorizeWrite

}={}){

    check(
        typeof client?.query==="function" &&
        typeof validateSaveInput==="function" &&
        typeof requestHash==="function" &&
        typeof authorizeWrite==="function",
        "INTENT_DEPENDENCIES_REQUIRED"
    );

    check(
        scope?.role==="OWNER" &&
        [scope.ownerId,scope.businessId,scope.branchId]
            .every(value=>
                typeof value==="string" &&
                UUID.test(value)
            ),
        "INTENT_AUTHENTICATED_SCOPE_REQUIRED"
    );

    const ids=Object.freeze([

        scope.ownerId,

        scope.businessId,

        scope.branchId
    ]);

    async function verifyScope(){

        const result=await client.query(

            "SELECT "+
            "current_setting('paisarule.owner_id',true) AS owner_id,"+
            "current_setting('paisarule.business_id',true) AS business_id,"+
            "current_setting('paisarule.branch_id',true) AS branch_id"
        );

        const row=result.rows[0];

        check(
            result.rowCount===1 &&
            row.owner_id===ids[0] &&
            row.business_id===ids[1] &&
            row.branch_id===ids[2],
            "INTENT_DATABASE_SCOPE_MISMATCH"
        );
    }

    async function requireWrite(){

        await verifyScope();

        check(
            await authorizeWrite({
                client,
                scope,
                operation:"COLLECTION_SAVE"
            })===true,
            "INTENT_WRITE_NOT_ALLOWED"
        );
    }

    // All mutating intent operations use the same lock.
    // Caller must own the PostgreSQL transaction.
    //
    // Never acquire this lock after the loan row lock.

    async function lockScope(){

        await client.query(

            "SELECT pg_advisory_xact_lock("+
            "hashtextextended($1,0))",

            [
                "PAISARULE_COLLECTION_INTENT_V1:"+
                ids.join(":")
            ]
        );
    }

    function validateId(requestId){

        check(
            typeof requestId==="string" &&
            UUID.test(requestId),
            "INTENT_REQUEST_ID_INVALID"
        );
    }

    function decode(row){

        check(
            row &&
            ["PREPARED","COMMITTED","CANCELLED"]
                .includes(row.state),
            "INTENT_STATE_INVALID"
        );

        const request=validateSaveInput(
            row.request_payload
        );

        check(
            request.requestId===row.request_id &&
            request.loanId===row.loan_id &&
            request.expectedRevision===
                String(row.expected_revision) &&
            requestHash(request)===
                row.request_sha256,
            "INTENT_STORED_IDENTITY_MISMATCH"
        );

        return {

            requestId:row.request_id,

            loanId:row.loan_id,

            state:row.state,

            request,

            collectionId:row.collection_id ?? null,

            createdAt:row.created_at,

            updatedAt:row.updated_at
        };
    }

    async function find(requestId,locked=false){

        validateId(requestId);

        const result=await client.query(

            "SELECT request_id,loan_id,"+
            "expected_revision::text AS expected_revision,"+
            "request_sha256,request_payload,state,"+
            "collection_id,created_at,updated_at "+
            "FROM public.paisarule_collection_intents "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND request_id=$4"+
            (locked?" FOR UPDATE":""),

            [...ids,requestId]
        );

        check(
            result.rowCount<=1,
            "INTENT_IDENTITY_AMBIGUOUS"
        );

        return result.rowCount===1
            ? decode(result.rows[0])
            : null;
    }

    async function prepare(input){

        const request=validateSaveInput(input);

        validateId(request.requestId);

        check(
            UUID.test(request.loanId),
            "INTENT_LOAN_ID_INVALID"
        );

        await requireWrite();

        await lockScope();

        const previous=await find(
            request.requestId,false
        );

        if(previous){

            check(
                requestHash(previous.request)===
                    requestHash(request),
                "IDEMPOTENCY_REQUEST_CONFLICT"
            );

            return {
                alreadyPrepared:true,
                intent:previous
            };
        }

        // Prevent another unresolved transaction
        // anywhere in the current Owner branch.

        const pending=await client.query(

            "SELECT i.request_id "+
            "FROM public.paisarule_collection_intents i "+
            "WHERE i.owner_id=$1 AND i.business_id=$2 "+
            "AND i.branch_id=$3 "+
            "AND (i.state='PREPARED' OR "+
            "(i.state='COMMITTED' AND NOT EXISTS ("+
            "SELECT 1 FROM "+
            "public.paisarule_collection_acknowledgements a "+
            "WHERE a.owner_id=i.owner_id "+
            "AND a.business_id=i.business_id "+
            "AND a.branch_id=i.branch_id "+
            "AND a.request_id=i.request_id))) "+
            "LIMIT 1",

            ids
        );

        check(
            pending.rowCount===0,
            "PREVIOUS_COLLECTION_INTENT_PENDING"
        );

        const loan=await client.query(

            "SELECT revision::text AS revision,"+
            "loan_payload "+
            "FROM public.paisarule_loans "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND loan_id=$4 "+
            "FOR UPDATE",

            [...ids,request.loanId]
        );

        check(
            loan.rowCount===1,
            "AUTHORITATIVE_LOAN_NOT_FOUND"
        );

        const current=loan.rows[0];

        check(
            current.revision===
                request.expectedRevision,
            "LOAN_REVISION_CHANGED"
        );

        check(
            current.loan_payload?.id===
                request.loanId &&
            current.loan_payload?.status==="ACTIVE" &&
            typeof current.loan_payload.outstanding==="number" &&
            Number.isFinite(
                current.loan_payload.outstanding
            ) &&
            current.loan_payload.outstanding>0,
            "LOAN_NOT_COLLECTIBLE"
        );

        // Do not allocate receipt numbers here.
        // Do not modify loan or collection records.

        await client.query(

            "INSERT INTO "+
            "public.paisarule_collection_intents "+
            "(owner_id,business_id,branch_id,"+
            "request_id,loan_id,expected_revision,"+
            "request_sha256,request_payload) "+
            "VALUES ($1,$2,$3,$4,$5,$6::bigint,$7,$8::jsonb)",

            [
                ...ids,

                request.requestId,

                request.loanId,

                request.expectedRevision,

                requestHash(request),

                JSON.stringify(request)
            ]
        );

        const prepared=await find(
            request.requestId
        );

        check(
            prepared?.state==="PREPARED",
            "INTENT_PREPARATION_NOT_CONFIRMED"
        );

        return {

            alreadyPrepared:false,

            intent:prepared
        };
    }

    async function discoverPending(){

        await verifyScope();

        const result=await client.query(

            "SELECT request_id,loan_id,"+
            "expected_revision::text AS expected_revision,"+
            "request_sha256,request_payload,state,"+
            "collection_id,created_at,updated_at "+
            "FROM public.paisarule_collection_intents "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND state='PREPARED' "+
            "ORDER BY created_at ASC,request_id ASC "+
            "LIMIT 2",

            ids
        );

        check(
            result.rowCount<=1,
            "MULTIPLE_PENDING_COLLECTION_INTENTS"
        );

        return result.rowCount===1
            ? decode(result.rows[0])
            : null;
    }

    async function recover(requestId){

        validateId(requestId);

        await verifyScope();

        return find(requestId);
    }

    // Must execute BEFORE the financial repository.
    // The branch lock remains held until COMMIT/ROLLBACK.

    async function requirePrepared(input){

        const request=validateSaveInput(input);

        await requireWrite();

        await lockScope();

        const intent=await find(
            request.requestId,false
        );

        check(
            intent,
            "COLLECTION_INTENT_REQUIRED"
        );

        check(
            requestHash(intent.request)===
                requestHash(request),
            "IDEMPOTENCY_REQUEST_CONFLICT"
        );

        check(
            intent.state!=="CANCELLED",
            "COLLECTION_INTENT_CANCELLED"
        );

        check(
            intent.state==="PREPARED" ||
            intent.state==="COMMITTED",
            "COLLECTION_INTENT_INVALID"
        );

        return intent;
    }

    // Must execute AFTER the existing financial repository
    // but BEFORE the caller commits its transaction.

    async function markCommitted(request,collection){

        check(
            typeof collection?.id==="string" &&
            UUID.test(collection.id),
            "COMMITTED_COLLECTION_ID_REQUIRED"
        );

        const intent=await requirePrepared(request);

        if(intent.state==="COMMITTED"){

            check(
                intent.collectionId===collection.id,
                "INTENT_RECEIPT_IDENTITY_MISMATCH"
            );

            return intent;
        }

        const updated=await client.query(

            "UPDATE public.paisarule_collection_intents "+
            "SET state='COMMITTED',collection_id=$5,"+
            "updated_at=clock_timestamp() "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND request_id=$4 "+
            "AND state='PREPARED'",

            [
                ...ids,

                intent.requestId,

                collection.id
            ]
        );

        check(
            updated.rowCount===1,
            "INTENT_COMMIT_TRANSITION_FAILED"
        );

        const committed=await find(
            intent.requestId
        );

        check(
            committed?.state==="COMMITTED" &&
            committed.collectionId===collection.id,
            "INTENT_COMMIT_NOT_CONFIRMED"
        );

        return committed;
    }

    // Explicit authenticated cancellation only.
    // Never cancel automatically after network timeout.
    // Uses the same branch lock as preparation and save.

    async function cancel(requestId){

        validateId(requestId);

        await requireWrite();

        await lockScope();

        const intent=await find(
            requestId,false
        );

        check(
            intent,
            "COLLECTION_INTENT_NOT_FOUND"
        );

        if(intent.state==="CANCELLED"){

            return intent;
        }

        check(
            intent.state==="PREPARED",
            "COMMITTED_COLLECTION_CANNOT_CANCEL"
        );

        const receipt=await client.query(

            "SELECT collection_id "+
            "FROM public.paisarule_collections "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND request_id=$4",

            [...ids,requestId]
        );

        check(
            receipt.rowCount===0,
            "COMMITTED_COLLECTION_CANNOT_CANCEL"
        );

        const updated=await client.query(

            "UPDATE public.paisarule_collection_intents "+
            "SET state='CANCELLED',"+
            "updated_at=clock_timestamp() "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND request_id=$4 "+
            "AND state='PREPARED'",

            [...ids,requestId]
        );

        check(
            updated.rowCount===1,
            "INTENT_CANCEL_TRANSITION_FAILED"
        );

        const cancelled=await find(requestId);

        check(
            cancelled?.state==="CANCELLED",
            "INTENT_CANCELLATION_NOT_CONFIRMED"
        );

        return cancelled;
    }

    async function discoverUnresolved(){

        await verifyScope();

        const result=await client.query(

            "SELECT i.request_id,i.loan_id,"+
            "i.expected_revision::text AS expected_revision,"+
            "i.request_sha256,i.request_payload,i.state,"+
            "i.collection_id,i.created_at,i.updated_at "+
            "FROM public.paisarule_collection_intents i "+
            "WHERE i.owner_id=$1 AND i.business_id=$2 "+
            "AND i.branch_id=$3 "+
            "AND (i.state='PREPARED' OR "+
            "(i.state='COMMITTED' AND NOT EXISTS ("+
            "SELECT 1 FROM "+
            "public.paisarule_collection_acknowledgements a "+
            "WHERE a.owner_id=i.owner_id "+
            "AND a.business_id=i.business_id "+
            "AND a.branch_id=i.branch_id "+
            "AND a.request_id=i.request_id))) "+
            "ORDER BY i.created_at,i.request_id "+
            "LIMIT 2",

            ids
        );

        check(
            result.rowCount<=1,
            "MULTIPLE_UNRESOLVED_COLLECTION_INTENTS"
        );

        return result.rowCount===1
            ? decode(result.rows[0])
            : null;
    }

    async function acknowledgeReceipt(
        requestId,
        collectionId
    ){

        validateId(requestId);

        check(
            typeof collectionId==="string" &&
            UUID.test(collectionId),
            "ACK_COLLECTION_ID_INVALID"
        );

        await verifyScope();

        // Caller must enforce authenticated Owner
        // acknowledgement authority in a transaction.

        await lockScope();

        const intent=await find(
            requestId,false
        );

        check(
            intent?.state==="COMMITTED",
            "COMMITTED_RECEIPT_ACK_REQUIRED"
        );

        check(
            intent.collectionId===collectionId,
            "ACK_RECEIPT_IDENTITY_MISMATCH"
        );

        await client.query(

            "INSERT INTO "+
            "public.paisarule_collection_acknowledgements "+
            "(owner_id,business_id,branch_id,"+
            "request_id,collection_id) "+
            "VALUES ($1,$2,$3,$4,$5) "+
            "ON CONFLICT "+
            "(owner_id,business_id,branch_id,request_id) "+
            "DO NOTHING",

            [
                ...ids,
                requestId,
                collectionId
            ]
        );

        const result=await client.query(

            "SELECT collection_id,acknowledged_at "+
            "FROM "+
            "public.paisarule_collection_acknowledgements "+
            "WHERE owner_id=$1 AND business_id=$2 "+
            "AND branch_id=$3 AND request_id=$4",

            [...ids,requestId]
        );

        check(
            result.rowCount===1 &&
            result.rows[0].collection_id===collectionId,
            "RECEIPT_ACK_NOT_CONFIRMED"
        );

        return {

            acknowledged:true,

            requestId,

            collectionId,

            acknowledgedAt:
                result.rows[0].acknowledged_at
        };
    }

    return Object.freeze({

        prepare,

        discoverPending,

        recover,

        requirePrepared,

        markCommitted,

        cancel,

        discoverUnresolved,

        acknowledgeReceipt
    });
}

module.exports=Object.freeze({
    createCollectionIntentRepository
});