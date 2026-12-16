
"use strict";

function check(value,code){

    if(!value){

        const error=Error(code);
        error.code=code;

        throw error;
    }
}

function validateReleaseInput(input){

    check(
        input &&
        typeof input==="object" &&
        !Array.isArray(input),
        "INVALID_GOLD_RELEASE_INPUT"
    );

    const keys=Object.keys(input).sort();

    check(
        JSON.stringify(keys)===
        JSON.stringify([
            "allocationId",
            "loanId",
            "remarks"
        ]),
        "INVALID_GOLD_RELEASE_FIELDS"
    );

    for(const field of [
        "allocationId","loanId"
    ]){

        check(
            typeof input[field]==="string" &&
            input[field].trim()===input[field] &&
            input[field].length>0 &&
            input[field].length<=200 &&
            !/[\x00-\x1f\x7f]/.test(input[field]),
            "INVALID_GOLD_RELEASE_ID"
        );
    }

    check(
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
            .test(input.loanId),
        "INVALID_GOLD_LOAN_ID"
    );

    check(
        typeof input.remarks==="string" &&
        input.remarks.length<=2000 &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/
            .test(input.remarks),
        "INVALID_GOLD_RELEASE_REMARKS"
    );

    return {
        allocationId:input.allocationId,
        loanId:input.loanId,
        remarks:input.remarks.trim()
    };
}

function projectGoldRelease({
    loan,
    allocation,
    input,
    ownerId,
    serverTimestamp
}){

    const request=validateReleaseInput(input);

    require("./paisaruleGoldFinancialClosure.D521.cjs")
        .assertFinancialClosure(loan);

    check(
        loan &&
        loan.id===request.loanId,
        "GOLD_RELEASE_LOAN_NOT_FOUND"
    );

    check(
        loan.status==="CLOSED" &&
        typeof loan.outstanding==="number" &&
        loan.outstanding===0,
        "GOLD_RELEASE_REQUIRES_FULL_SETTLEMENT"
    );

    check(
        allocation &&
        allocation.id===request.allocationId &&
        allocation.loanId===loan.id &&
        allocation.customerId===loan.customerId &&
        allocation.loanNumber===loan.loanNumber,
        "GOLD_RELEASE_ALLOCATION_MISMATCH"
    );

    check(
        typeof ownerId==="string" &&
        ownerId.length>0 &&
        typeof serverTimestamp==="string" &&
        Number.isFinite(Date.parse(serverTimestamp)) &&
        Number.isFinite(Date.parse(allocation.allocatedAt)) &&
        Date.parse(serverTimestamp)>=
            Date.parse(allocation.allocatedAt),
        "GOLD_RELEASE_SERVER_EVIDENCE_REQUIRED"
    );

    if(allocation.status==="RELEASED"){

        check(
            typeof allocation.releasedBy==="string" &&
            allocation.releasedBy.length>0 &&
            Number.isFinite(
                Date.parse(allocation.releasedAt)
            ) &&
            Date.parse(allocation.releasedAt)>=
                Date.parse(allocation.allocatedAt),
            "GOLD_RELEASE_HISTORY_INVALID"
        );

        check(
            allocation.releasedBy===ownerId &&
            (allocation.releaseRemarks ?? "")===request.remarks,
            "GOLD_RELEASE_REPLAY_CONFLICT"
        );

        return {

            replayed:true,

            allocation:structuredClone(
                allocation
            )
        };
    }

    check(
        allocation.status==="OCCUPIED",
        "GOLD_RELEASE_REQUIRES_OCCUPIED_CUSTODY"
    );

    check(
        allocation.location &&
        allocation.locationCode &&
        !allocation.releasedAt &&
        !allocation.releasedBy,
        "INVALID_OCCUPIED_GOLD_CUSTODY"
    );

    return {

        replayed:false,

        allocation:{

            ...structuredClone(allocation),

            status:"RELEASED",

            releasedBy:ownerId,

            releasedAt:serverTimestamp,

            releaseRemarks:request.remarks
        }
    };
}

module.exports=Object.freeze({

    validateReleaseInput,

    projectGoldRelease
});
