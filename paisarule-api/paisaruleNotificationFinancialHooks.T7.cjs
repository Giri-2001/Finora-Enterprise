"use strict";

const {
    dateOnly,
    safeText
}=require("./paisaruleNotificationEventContract.T7.cjs");

const {
    enqueueWithoutFinancialFailure
}=require("./paisaruleNotificationEnqueueRepository.T7.cjs");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function moneyPaise(value){
    if(typeof value!=="number" ||
       !Number.isFinite(value) ||
       value<0){
        throw Error("INVALID_NOTIFICATION_MONEY");
    }

    const amount=Math.round(value*100);

    if(!Number.isSafeInteger(amount) ||
       Math.abs(value*100-amount)>=0.000001){
        throw Error("INVALID_NOTIFICATION_PRECISION");
    }

    return String(amount);
}

function loanEvidence(loan){
    if(!loan || !UUID.test(loan.id || "") ||
       typeof loan.loanDate!=="string"){
        throw Error("INVALID_NOTIFICATION_LOAN");
    }

    const date=loan.loanDate;

    if(!/^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/.test(date)){
        throw Error("INVALID_NOTIFICATION_LOAN_DATE");
    }

    const amountPaise=moneyPaise(loan.amount);
    const disbursedAmountPaise=moneyPaise(
        loan.netDisbursement
    );

    if(BigInt(amountPaise)<=0n ||
       BigInt(disbursedAmountPaise)<=0n ||
       BigInt(disbursedAmountPaise)>BigInt(amountPaise)){
        throw Error("INVALID_NOTIFICATION_DISBURSEMENT");
    }

    return Object.freeze({
        type:"LOAN_DISBURSEMENT",
        customerId:safeText(loan.customerId),
        sourceReference:safeText(loan.loanNumber),
        businessDate:dateOnly(date.slice(0,10)),
        amountPaise,
        disbursedAmountPaise
    });
}

function collectionEvidence(collection){
    if(!collection ||
       !UUID.test(collection.id || "")){
        throw Error("INVALID_NOTIFICATION_COLLECTION");
    }

    return Object.freeze({
        type:"COLLECTION_RECEIPT",
        customerId:safeText(collection.customerId),
        sourceReference:safeText(collection.receiptNumber),
        loanNumber:safeText(collection.loanNumber),
        businessDate:dateOnly(collection.receiptDate),
        amountPaise:moneyPaise(collection.paymentAmount)
    });
}

/*
 * Internal financial transaction integration only.
 * Scope comes from the existing authenticated server
 * transaction, never from a public request.
 */

function ownerScope(scope){
    if(!scope ||
       (scope.role!==undefined && scope.role!=="OWNER") ||
       ![scope.ownerId,scope.businessId,scope.branchId]
          .every(x=>typeof x==="string" && UUID.test(x))){
        throw Error("NOTIFICATION_HOOK_SCOPE_DENIED");
    }

    return Object.freeze({
        ownerId:scope.ownerId,
        businessId:scope.businessId,
        branchId:scope.branchId,
        role:"OWNER"
    });
}

/*
 * Recovery journal is review-only.
 * Do not automatically send a previously failed event
 * unless original consent eligibility can be established.
 */

async function recordRecovery(client,scope,type,record){
    await client.query(
        "SAVEPOINT notification_recovery_t7"
    );

    try{
        if(!record || !UUID.test(record.id || "")){
            throw Error("RECOVERY_REFERENCE_INVALID");
        }

        const result=await client.query(`
            INSERT INTO
                public.paisarule_notification_financial_recovery
            (
                owner_id,business_id,branch_id,
                notification_type,financial_record_id
            )
            SELECT
                $1::uuid,$2::uuid,$3::uuid,$4,$5::uuid
            WHERE
                current_user IN (
                    'paisarule_api_login',
                    'paisarule_api_runtime'
                )
                AND pg_has_role(
                    current_user,
                    'paisarule_api_runtime',
                    'USAGE'
                )
                AND EXISTS (
                    SELECT 1 FROM pg_catalog.pg_roles r
                    WHERE r.rolname=current_user
                    AND NOT r.rolsuper
                    AND NOT r.rolbypassrls
                )
        `,[
            scope.ownerId,
            scope.businessId,
            scope.branchId,
            type,
            record.id
        ]);

        if(result.rowCount!==1){
            throw Error("RECOVERY_AUTHORITY_DENIED");
        }

        await client.query(
            "RELEASE SAVEPOINT notification_recovery_t7"
        );

        return {status:"RECOVERY_RECORDED"};

    }catch(error){
        try{
            await client.query(
                "ROLLBACK TO SAVEPOINT notification_recovery_t7"
            );

            await client.query(
                "RELEASE SAVEPOINT notification_recovery_t7"
            );

        }catch{
            throw Error(
                "NOTIFICATION_TRANSACTION_UNRECOVERABLE"
            );
        }

        // No customer name, email or amount in logs.
        console.error(
            "PAISARULE_NOTIFICATION_RECOVERY_JOURNAL_FAILED",
            type,
            UUID.test(record?.id || "") ? record.id : "INVALID"
        );

        return {status:"RECOVERY_JOURNAL_FAILED"};
    }
}

function createHooks({
    enqueue=enqueueWithoutFinancialFailure
}={}){
    async function run(client,scope,type,record,project){
        const verified=ownerScope(scope);

        let evidence;

        try{
            evidence=project(record);
        }catch{
            return recordRecovery(
                client,verified,type,record
            );
        }

        const result=await enqueue(
            client,verified,evidence
        );

        if(result?.status==="RECOVERY_REQUIRED"){
            return recordRecovery(
                client,verified,type,record
            );
        }

        return result;
    }

    return Object.freeze({
        afterLoan(client,scope,result){
            if(result?.replayed===true){
                return Promise.resolve({
                    status:"SKIPPED_REPLAY"
                });
            }

            return run(
                client,scope,
                "LOAN_DISBURSEMENT",
                result.loan,
                loanEvidence
            );
        },

        afterCollection(client,scope,collection){
            return run(
                client,scope,
                "COLLECTION_RECEIPT",
                collection,
                collectionEvidence
            );
        }
    });
}

const hooks=createHooks();

module.exports=Object.freeze({
    loanEvidence,
    collectionEvidence,
    createHooks,
    afterLoan:hooks.afterLoan,
    afterCollection:hooks.afterCollection
});