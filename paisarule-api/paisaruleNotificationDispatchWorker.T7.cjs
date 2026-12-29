"use strict";

const {
    claim,
    settle
}=require("./paisaruleNotificationDispatchRepository.T7.cjs");

/*
 * Internal worker only.
 *
 * withTransaction must establish authenticated scoped
 * dispatcher authority, commit successfully before returning,
 * and discard failed database connections.
 *
 * loadContext must read the current locked Customer,
 * preference and business identity from PostgreSQL.
 *
 * No public endpoint or renderer-supplied recipient.
 */

function createDispatchWorker({
    withTransaction,
    loadContext,
    templates,
    transport,
    claimEvent=claim,
    settleEvent=settle
}={}){
    if(
        typeof withTransaction!=="function" ||
        typeof loadContext!=="function" ||
        typeof templates?.render!=="function" ||
        typeof transport?.sendMail!=="function" ||
        typeof claimEvent!=="function" ||
        typeof settleEvent!=="function"
    ){
        throw Error("DISPATCH_WORKER_DEPENDENCIES_REQUIRED");
    }

    async function dispatchOne(scope,id){

        // The claim must be durable BEFORE external dispatch.
        const prepared=await withTransaction(
            scope,
            async client=>{
                const context=await loadContext(
                    client,scope,id
                );

                if(!context?.customer){
                    throw Error(
                        "DISPATCH_WORKER_CUSTOMER_REQUIRED"
                    );
                }

                const result=await claimEvent(
                    client,scope,id,context.customer
                );

                if(result.status!=="PROCESSING"){
                    return result;
                }

                let message;

                try {
                    message=templates.render({
                        event:{
                            ...result.event,
                            business_date:
                                result.event.business_date_text ??
                                result.event.business_date
                        },
                        customer:context.customer,
                        preference:context.preference,
                        business:context.business
                    });

                    if(
                        !message ||
                        message.to!==result.event.recipient_email ||
                        message.to!==context.customer.email ||
                        !/^[a-f0-9]{64}$/.test(
                            result.attemptKey || ""
                        )
                    ){
                        throw Error(
                            "DISPATCH_WORKER_MESSAGE_MISMATCH"
                        );
                    }

                }catch{
                    // No provider call when rendering fails.
                    const failed=await settleEvent(
                        client,scope,id,
                        result.attemptId,
                        {status:"REJECTED"}
                    );

                    return {
                        status:failed.status,
                        providerCalled:false,
                        reason:"MESSAGE_PREPARATION_FAILED"
                    };
                }

                return {
                    status:"PROCESSING",
                    attemptId:result.attemptId,
                    attemptKey:result.attemptKey,
                    message
                };
            }
        );

        if(prepared.status!=="PROCESSING"){
            return prepared;
        }

        let outcome;

        try{
            const result=await transport.sendMail(
                prepared.message,
                prepared.attemptKey
            );

            if(
                result?.accepted===true &&
                typeof result.messageId==="string" &&
                /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
                    .test(result.messageId)
            ){
                outcome={
                    status:"ACCEPTED",
                    messageId:result.messageId
                };
            }else if(
                result?.accepted===false &&
                result?.uncertain!==true &&
                [
                    "PROVIDER_REJECTED",
                    "INVALID_MESSAGE",
                    "INVALID_BRAND_ATTACHMENT",
                    "INVALID_IDEMPOTENCY_KEY"
                ].includes(result.status)
            ){
                outcome={status:"REJECTED"};
            }else{
                outcome={status:"UNCERTAIN"};
            }
        }catch{
            outcome={status:"UNCERTAIN"};
        }

        try{
            // Separate transaction records actual outcome.
            // No email retry is performed here.

            const settled=await withTransaction(
                scope,
                client=>settleEvent(
                    client,scope,id,
                    prepared.attemptId,
                    outcome
                )
            );

            if(settled.status==="STALE_ATTEMPT"){
                return {
                    status:"RECONCILIATION_REQUIRED",
                    providerCalled:true,
                    reason:"STALE_ATTEMPT"
                };
            }

            return {
                status:settled.status,
                providerCalled:true
            };

        }catch{
            // Provider acceptance may already have happened.
            // Never repeat a send because settlement failed.
            return {
                status:"RECONCILIATION_REQUIRED",
                providerCalled:true,
                reason:"SETTLEMENT_NOT_CONFIRMED"
            };
        }
    }

    return Object.freeze({dispatchOne});
}

module.exports=Object.freeze({
    createDispatchWorker
});