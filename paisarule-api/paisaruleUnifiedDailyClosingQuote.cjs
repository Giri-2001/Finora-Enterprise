"use strict";

const {
    createClosingHistoryReader
}=require("./paisaruleClosingHistoryReader.cjs");

const {
    createDailyClosingCalculator
}=require("./paisaruleIntegratedDailyClosingQuote.cjs");

function check(value,code){

    if(!value){
        throw Error(code);
    }
}

function createUnifiedClosingQuote({

    dateOnly,

    scheduleEvidence,

    resolveVerifiedCollectionContract

}){

    check(
        typeof dateOnly==="function" &&
        typeof scheduleEvidence==="function" &&
        typeof resolveVerifiedCollectionContract==="function",
        "CLOSING_AUTHORITY_REQUIRED"
    );

    const historyReader=createClosingHistoryReader({

        dateOnly,

        scheduleEvidence
    });

    const calculate=createDailyClosingCalculator(
        scheduleEvidence
    );

    return async function quote(

        client,

        scope,

        loan,

        receiptDate,

        serverDate,

        expectedRevision
    ){

        check(
            typeof expectedRevision==="string" &&
            /^[1-9][0-9]*$/.test(expectedRevision),
            "CLOSING_REVISION_REQUIRED"
        );

        const date=dateOnly(receiptDate);

        const history=await historyReader.read(

            client,

            scope,

            loan,

            date,

            serverDate
        );

        check(
            history.revision===expectedRevision,
            "CLOSING_REVISION_CHANGED"
        );

        let additionalPenalty=0;

        let policyId=null;

        if(date>history.maturityDate){

            const contract=
                await resolveVerifiedCollectionContract(
                    client,
                    scope,
                    loan,
                    date,
                    history.revision
                );

            /*
             * The existing monthly policy explicitly
             * verifies separation from the final EMI fee.
             *
             * Do not assume the same for arbitrary
             * legacy date-specific evidence.
             */

            check(
                contract &&
                contract.policyId===
                    require("./paisaruleDynamicClosingPenalty.cjs").POLICY_ID &&
                contract.separateFromSchedule===true &&
                contract.postMaturityInterestBasis==="DAILY" &&
                contract.interestDayDivisor===30 &&
                contract.loanId===loan.id &&
                contract.penaltyEvidenceThroughDate===date &&
                contract.accrualStartDate===history.maturityDate &&
                contract.monthlyRatePercent===
                    history.monthlyRatePercent &&
                typeof contract.verifiedAdditionalPenalty==="number" &&
                Number.isFinite(
                    contract.verifiedAdditionalPenalty
                ) &&
                contract.verifiedAdditionalPenalty>=0,
                "CLOSING_CONTRACT_REVIEW_REQUIRED"
            );

            additionalPenalty=
                contract.verifiedAdditionalPenalty;

            policyId=contract.policyId;
        }

        const result=calculate(

            loan,

            date,

            serverDate,

            history,

            {

                verified:true,

                loanId:loan.id,

                throughDate:date,

                separateFromSchedule:true,

                amount:additionalPenalty
            }
        );

        check(
            Number.isSafeInteger(result.totalPayable) &&
            result.totalPayable>0,
            "CLOSING_WHOLE_RUPEE_REQUIRED"
        );

        return Object.freeze({

            ...result,

            mode:"DAILY_CLOSING",

            revision:history.revision,

            latestCollectionDate:
                history.latestCollectionDate,

            minimumCollectionDate:
                history.latestCollectionDate,

            maximumCollectionDate:
                dateOnly(serverDate),

            policyId,

            previewOnly:true
        });
    };
}

module.exports=Object.freeze({
    createUnifiedClosingQuote
});