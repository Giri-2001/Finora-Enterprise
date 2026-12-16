"use strict";

const {dateOnly}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

const {scheduleEvidence}=require(
    "./paisaruleManualCollectionAuthority.D521.cjs"
);

const {

    POLICY_ID,

    calculateDynamicPenalty

}=require("./paisaruleDynamicClosingPenalty.cjs");

function check(condition,code){

    if(!condition){

        const error=new Error(code);

        error.code=code;

        throw error;
    }
}

/*
 * Uses existing verified contract evidence.
 * No automatic policy enrollment.
 * No client-provided financial authority.
 * No SQL writes.
 */

async function resolveDynamicClosingContract(
    client,
    scope,
    loan,
    receiptDate,
    expectedRevision
){

    const uuid=
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

    check(

        typeof client?.query==="function" &&

        scope?.role==="OWNER" &&

        [scope.ownerId,
         scope.businessId,
         scope.branchId].every(
            value=>typeof value==="string" &&
            uuid.test(value)
        ) &&

        loan?.status==="ACTIVE" &&

        loan.interestType==="interestOnly" &&

        typeof expectedRevision==="string" &&

        /^[1-9][0-9]*$/.test(expectedRevision),

        "DYNAMIC_CONTRACT_SCOPE_REQUIRED"
    );

    const date=dateOnly(receiptDate);

    const ids=[
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];

    const identity=await client.query(`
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

    check(

        identity.rowCount===1 &&

        identity.rows[0].owner_id===ids[0] &&

        identity.rows[0].business_id===ids[1] &&

        identity.rows[0].branch_id===ids[2],

        "DYNAMIC_CONTRACT_SCOPE_MISMATCH"
    );

    const result=await client.query(`

        SELECT

            e.contract_payload,

            e.source_reference,

            e.verified_at

        FROM public.paisarule_maturity_contract_evidence e

        JOIN public.paisarule_loans l
          ON l.owner_id=e.owner_id
         AND l.business_id=e.business_id
         AND l.branch_id=e.branch_id
         AND l.loan_id=e.loan_id
         AND l.revision=e.loan_revision

        WHERE e.owner_id=$1
          AND e.business_id=$2
          AND e.branch_id=$3
          AND e.loan_id=$4
          AND e.evidence_date=$5::date
          AND l.loan_payload=$6::jsonb
          AND l.revision=$7::bigint
          AND e.verified_at IS NOT NULL

    `,[

        ...ids,

        loan.id,

        date,

        JSON.stringify(loan),

        expectedRevision
    ]);

    check(

        result.rowCount===1,

        "DYNAMIC_CONTRACT_VERIFIED_EVIDENCE_REQUIRED"
    );

    const row=result.rows[0];

    const policy=row.contract_payload;

    check(

        policy?.policyId===POLICY_ID &&

        policy.loanId===loan.id &&

        policy.penaltyEvidenceThroughDate===date &&

        policy.contractVerified===true &&

        policy.sourceReference===row.source_reference &&

        typeof row.source_reference==="string" &&

        row.source_reference.trim().length>0 &&

        Number.isFinite(
            new Date(row.verified_at).getTime()
        ) &&

        /*
         * Daily post-maturity interest must be
         * explicitly supported by the verified
         * customer contract.
         */

        policy.postMaturityInterestBasis==="DAILY" &&

        policy.interestDayDivisor===30 &&

        policy.monthlyRatePercent===loan.interest,

        "DYNAMIC_CONTRACT_TERMS_INVALID"
    );

    const calculated=calculateDynamicPenalty(

        loan,

        date,

        policy,

        scheduleEvidence
    );

    return Object.freeze({

        loanId:loan.id,

        policyId:POLICY_ID,

        accrualStartDate:
            calculated.maturityDate,

        monthlyRatePercent:
            policy.monthlyRatePercent,

        penaltyEvidenceThroughDate:date,

        verifiedAdditionalPenalty:
            calculated.recurringPenalty,

        recurringChargeDates:
            calculated.recurringChargeDates,

        separateFromSchedule:true,

        postMaturityInterestBasis:"DAILY",

        interestDayDivisor:30
    });
}

module.exports=Object.freeze({

    resolveDynamicClosingContract
});