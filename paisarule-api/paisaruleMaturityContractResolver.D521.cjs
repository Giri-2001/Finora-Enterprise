"use strict";

const {
    dateOnly
}=require("./paisaruleCollectionDateHelper.D521.cjs");

const {
    completedMonths
}=require("./paisaruleMaturitySettlement.D521.cjs");

const MONTHLY_POLICY_ID=
    "PAISARULE-MATURITY-MONTHLY-100-V1";

const MONTHLY_PENALTY_PAISE=10000;

/*
 * Option B:
 * Rs.100 for each completed month after maturity.
 *
 * Only applicable to a verified, enrolled contract.
 * Never infer enrollment from the ordinary late fee.
 */

function buildMonthlyContract(
    policy,
    loan,
    maturity,
    date
){

    check(
        policy &&
        policy.policy_id===MONTHLY_POLICY_ID &&
        policy.loan_id===loan.id &&
        policy.accrual_start_date===maturity &&
        policy.monthly_penalty_paise===
            MONTHLY_PENALTY_PAISE &&
        policy.contract_verified===true &&
        policy.separate_from_final_emi_penalty===true &&
        typeof policy.source_reference==="string" &&
        policy.source_reference.trim().length>0 &&
        typeof loan.interest==="number" &&
        Number.isFinite(loan.interest) &&
        loan.interest>=0 &&
        typeof policy.monthly_rate_percent==="number" &&
        policy.monthly_rate_percent===loan.interest,
        "MATURITY_MONTHLY_POLICY_INVALID"
    );

    const months=completedMonths(
        maturity,date
    );

    const penaltyPaise=
        months*MONTHLY_PENALTY_PAISE;

    check(
        Number.isSafeInteger(penaltyPaise) &&
        penaltyPaise>=0,
        "MATURITY_MONTHLY_PENALTY_OVERFLOW"
    );

    return Object.freeze({

        loanId:loan.id,

        policyId:MONTHLY_POLICY_ID,

        simpleMonthlyInterest:true,

        completedMonthsOnly:true,

        accrualStartDate:maturity,

        monthlyRatePercent:loan.interest,

        verifiedAdditionalPenalty:
            penaltyPaise/100,

        penaltyEvidenceThroughDate:date
    });
}

function check(condition,message){

    if(!condition){

        const error=new Error(message);

        error.code=message;

        throw error;
    }
}

function money(value){

    const cents=Math.round(value*100);

    return (
        typeof value==="number" &&
        Number.isFinite(value) &&
        value>=0 &&
        Number.isSafeInteger(cents) &&
        Math.abs(value*100-cents)<0.000001
    );
}

/*
 * Server-only evidence reader.
 *
 * Uses the same authenticated PostgreSQL client
 * and tenant scope as the Collection operation.
 *
 * Never accepts financial evidence from the client.
 * Never substitutes zero for missing penalty evidence.
 */

async function resolveVerifiedCollectionContract(
    client,
    scope,
    loan,
    receiptDate
){

    check(
        typeof client?.query==="function" &&
        scope?.role==="OWNER" &&
        loan &&
        typeof loan.id==="string" &&
        loan.id.length>0 &&
        loan.status==="ACTIVE" &&
        loan.interestType==="interestOnly",
        "MATURITY_VERIFIED_SCOPE_REQUIRED"
    );

    const uuid=
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

    check(
        [
            scope.ownerId,
            scope.businessId,
            scope.branchId
        ].every(
            value=>typeof value==="string" &&
                uuid.test(value)
        ),
        "MATURITY_SCOPE_INVALID"
    );

    const date=dateOnly(receiptDate);

    const fields=[
        "schedule",
        "emiSchedule",
        "installments"
    ].filter(
        key=>Array.isArray(loan[key])
    );

    check(
        fields.length===1 &&
        loan[fields[0]].length>0,
        "MATURITY_SCHEDULE_REQUIRED"
    );

    const maturity=loan[fields[0]]
        .map(row=>dateOnly(row.dueDate))
        .sort()
        .at(-1);

    check(
        date>maturity,
        "MATURITY_NOT_EXPIRED"
    );

    // Resolve a previously verified monthly policy
    // against the current authenticated Loan payload.
    // No per-date evidence INSERT is required.

    const enrolled=await client.query(`
        SELECT
            p.loan_id,
            p.policy_id,
            to_char(
                p.accrual_start_date,
                'YYYY-MM-DD'
            ) AS accrual_start_date,
            p.monthly_penalty_paise,
            p.monthly_rate_percent::double precision
                AS monthly_rate_percent,
            p.contract_verified,
            p.separate_from_final_emi_penalty,
            p.source_reference
        FROM public.paisarule_maturity_monthly_policies p
        JOIN public.paisarule_loans l
          ON l.owner_id=p.owner_id
         AND l.business_id=p.business_id
         AND l.branch_id=p.branch_id
         AND l.loan_id=p.loan_id
        WHERE p.owner_id=$1
          AND p.business_id=$2
          AND p.branch_id=$3
          AND p.loan_id=$4
          AND l.loan_payload=$5::jsonb
    `,[
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        loan.id,
        JSON.stringify(loan)
    ]);

    check(
        enrolled.rowCount===0 ||
        enrolled.rowCount===1,
        "MATURITY_MONTHLY_POLICY_AMBIGUOUS"
    );

    if(enrolled.rowCount===1){

        return buildMonthlyContract(
            enrolled.rows[0],
            loan,
            maturity,
            date
        );
    }

    // Legacy contracts retain their existing verified
    // date-specific evidence path.
    // Never silently apply the new monthly charge.

    const result=await client.query(`
        SELECT
            e.contract_payload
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
    `,[
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        loan.id,
        date,
        JSON.stringify(loan)
    ]);

    check(
        result.rowCount===1,
        "MATURITY_VERIFIED_EVIDENCE_REQUIRED"
    );

    const contract=result.rows[0].contract_payload;

    check(
        contract &&
        contract.loanId===loan.id &&
        typeof contract.policyId==="string" &&
        contract.policyId.trim().length>0 &&
        contract.simpleMonthlyInterest===true &&
        contract.completedMonthsOnly===true &&
        contract.accrualStartDate===maturity &&
        typeof contract.monthlyRatePercent==="number" &&
        Number.isFinite(contract.monthlyRatePercent) &&
        contract.monthlyRatePercent>=0 &&
        contract.monthlyRatePercent===loan.interest &&
        money(contract.verifiedAdditionalPenalty) &&
        contract.penaltyEvidenceThroughDate===date,
        "MATURITY_VERIFIED_CONTRACT_INVALID"
    );

    return Object.freeze({

        loanId:contract.loanId,

        policyId:contract.policyId,

        simpleMonthlyInterest:true,

        completedMonthsOnly:true,

        accrualStartDate:contract.accrualStartDate,

        monthlyRatePercent:contract.monthlyRatePercent,

        verifiedAdditionalPenalty:
            contract.verifiedAdditionalPenalty,

        penaltyEvidenceThroughDate:
            contract.penaltyEvidenceThroughDate
    });
}

module.exports=Object.freeze({
    resolveVerifiedCollectionContract,
    buildMonthlyContract
});