"use strict";

const {dateOnly}=require(
    "./paisaruleCollectionDateHelper.D521.cjs"
);

const {scheduleEvidence}=require(
    "./paisaruleManualCollectionAuthority.D521.cjs"
);

const {createUnifiedClosingQuote}=require(
    "./paisaruleUnifiedDailyClosingQuote.cjs"
);

const {projectDailyClosing}=require(
    "./paisaruleDailyClosingPersistence.cjs"
);

function createDailyClosingAction({
    client,
    scope,
    resolveVerifiedContract
}){

    const {
        resolveDynamicClosingContract
    }=require(
        "./paisaruleDynamicClosingContractReader.D521.cjs"
    );

    const unified=createUnifiedClosingQuote({

        dateOnly,

        scheduleEvidence,

        resolveVerifiedCollectionContract:
            resolveDynamicClosingContract
    });

    async function quote(loan,request,server){

        if(
            loan.status!=="ACTIVE" ||
            loan.id!==request.loanId ||
            request.mode!=="DAILY_CLOSING" ||
            request.discountAmount!==0 ||
            request.selectedEmiNumbers.length!==0
        ){
            throw Error(
                "DAILY_CLOSE_REQUEST_INVALID"
            );
        }

        const q=await unified(

            client,
            scope,
            loan,
            request.receiptDate,
            server.serverDate,
            server.revision
        );

        return Object.freeze({

            ...q,

            receiptDate:request.receiptDate,

            serverDate:server.serverDate,

            outstanding:loan.outstanding,

            requestedDiscount:0,

            selectedEmiNumbers:[],

            maximumDiscount:0,

            protectedPrincipal:q.principal,

            penaltyAmount:q.unpaidPenalty,

            penaltyReceived:q.unpaidPenalty,

            cashReceived:q.totalPayable,

            minimumCash:q.totalPayable,

            maximumCash:q.totalPayable,

            requiredCash:q.totalPayable,

            remainingOutstanding:0,

            principalWaiver:0
        });
    }

    async function project(loan,request,server){

        // Called only inside the existing locked
        // collection persistence transaction.

        const q=await quote(
            loan,
            request,
            {
                ...server,
                revision:request.expectedRevision
            }
        );

        return projectDailyClosing(

            loan,
            request,
            server,
            q,
            scheduleEvidence
        );
    }

    return Object.freeze({
        quote,
        project
    });
}

module.exports=Object.freeze({
    createDailyClosingAction
});