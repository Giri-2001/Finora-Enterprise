"use strict";

function check(condition,code){

    if(!condition){

        const error=new Error(code);

        error.code=code;

        throw error;
    }
}

function strict(input,fields){

    check(

        input &&
        typeof input==="object" &&
        !Array.isArray(input) &&

        Object.keys(input).length===fields.length &&

        fields.every(key=>
            Object.prototype.hasOwnProperty.call(
                input,key
            )
        ),

        "RECOVERY_COMMAND_FIELDS_INVALID"
    );
}

function uuid(value){

    return typeof value==="string" &&

        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
            .test(value);
}

function validateRecoveryCommand(input){

    check(

        input &&
        typeof input==="object" &&
        !Array.isArray(input),

        "RECOVERY_COMMAND_REQUIRED"
    );

    // Preserve the existing receipt recovery contract.

    if(
        !Object.prototype.hasOwnProperty.call(
            input,"operation"
        )
    ){

        strict(input,["requestId"]);

        check(
            uuid(input.requestId),
            "RECOVERY_REQUEST_ID_INVALID"
        );

        return {
            operation:"RECOVER",
            requestId:input.requestId
        };
    }

    switch(input.operation){

        case "DISCOVER":

            strict(input,["operation"]);

            break;

        case "PREPARE":

            strict(input,[
                "operation",
                "request"
            ]);

            check(

                input.request &&
                typeof input.request==="object" &&
                !Array.isArray(input.request),

                "RECOVERY_SAVE_REQUEST_REQUIRED"
            );

            break;

        case "CANCEL":

            strict(input,[
                "operation",
                "requestId"
            ]);

            check(
                uuid(input.requestId),
                "RECOVERY_REQUEST_ID_INVALID"
            );

            break;

        case "ACKNOWLEDGE":

            strict(input,[
                "operation",
                "requestId",
                "collectionId"
            ]);

            check(

                uuid(input.requestId) &&
                uuid(input.collectionId),

                "RECOVERY_ACK_IDENTITY_INVALID"
            );

            break;

        default:

            throw Error(
                "RECOVERY_OPERATION_NOT_ALLOWED"
            );
    }

    return input;
}

function createCollectionRecoveryDispatcher({

    repository,

    recoverReceipt,

    verifyOwner,

    authorizeAcknowledge

}={}){

    check(

        repository &&

        [
            "discoverUnresolved",
            "prepare",
            "cancel",
            "acknowledgeReceipt"
        ].every(name=>
            typeof repository[name]==="function"
        ) &&

        typeof recoverReceipt==="function" &&

        typeof verifyOwner==="function",

        "RECOVERY_DISPATCH_DEPENDENCIES_REQUIRED"
    );

    return async function dispatch(input){

        const command=
            validateRecoveryCommand(input);

        check(

            await verifyOwner()===true,

            "RECOVERY_OWNER_AUTHORITY_REQUIRED"
        );

        switch(command.operation){

            case "RECOVER":

                return recoverReceipt({
                    requestId:command.requestId
                });

            case "DISCOVER": {

                const intent=
                    await repository.discoverUnresolved();

                if(!intent){

                    return {
                        operation:"DISCOVER",
                        found:false,
                        intent:null,
                        collection:null
                    };
                }

                let collection=null;

                if(intent.state==="COMMITTED"){

                    const receipt=
                        await recoverReceipt({

                            requestId:
                                intent.requestId
                        });

                    check(

                        receipt?.found===true &&

                        receipt.collection?.id===
                            intent.collectionId,

                        "RECOVERY_RECEIPT_RECONCILIATION_REQUIRED"
                    );

                    collection=
                        receipt.collection;
                }

                check(

                    intent.state==="PREPARED" ||
                    intent.state==="COMMITTED",

                    "RECOVERY_UNRESOLVED_STATE_INVALID"
                );

                return {

                    operation:"DISCOVER",

                    found:true,

                    intent,

                    collection
                };
            }

            case "PREPARE": {

                // Repository independently enforces
                // write permission and branch lock.

                const result=
                    await repository.prepare(
                        command.request
                    );

                return {

                    operation:"PREPARE",

                    ...result
                };
            }

            case "CANCEL": {

                // Repository independently enforces
                // write permission and branch lock.

                const intent=
                    await repository.cancel(
                        command.requestId
                    );

                return {

                    operation:"CANCEL",

                    intent
                };
            }

            case "ACKNOWLEDGE": {

                // Never treat read permission alone
                // as acknowledgement authorization.

                check(

                    typeof authorizeAcknowledge===
                        "function" &&

                    await authorizeAcknowledge()===true,

                    "RECOVERY_ACK_AUTHORITY_REQUIRED"
                );

                const result=
                    await repository.acknowledgeReceipt(

                        command.requestId,

                        command.collectionId
                    );

                return {

                    operation:"ACKNOWLEDGE",

                    ...result
                };
            }

            default:

                throw Error(
                    "RECOVERY_OPERATION_NOT_ALLOWED"
                );
        }
    };
}

module.exports=Object.freeze({

    validateRecoveryCommand,

    createCollectionRecoveryDispatcher
});