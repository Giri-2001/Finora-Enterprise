"use strict";

const {
    validateRecoveryCommand
}=require(
    "./paisaruleCollectionRecoveryDispatcher.D521.cjs"
);

const COMMAND_OPERATIONS=Object.freeze({

    DISCOVER:"COLLECTION_DISCOVER",

    PREPARE:"COLLECTION_PREPARE",

    CANCEL:"COLLECTION_CANCEL",

    ACKNOWLEDGE:"COLLECTION_ACKNOWLEDGE"
});

function classifyRecoveryCommand(input){

    const command=validateRecoveryCommand(input);

    if(command.operation==="RECOVER"){

        return "COLLECTION_RECOVER";
    }

    const operation=COMMAND_OPERATIONS[
        command.operation
    ];

    if(!operation){

        throw Error(
            "RECOVERY_OPERATION_NOT_ALLOWED"
        );
    }

    return operation;
}

function isRecoveryCommandOperation(operation){

    return Object.values(
        COMMAND_OPERATIONS
    ).includes(operation);
}

module.exports=Object.freeze({

    classifyRecoveryCommand,

    isRecoveryCommandOperation
});