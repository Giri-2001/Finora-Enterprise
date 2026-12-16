
"use strict";

const {
    projectCollectionForPersistence
}=require(
    "./paisaruleCollectionPersistenceAdapter.D521.cjs"
);

const {
    isMatured,
    projectMaturityForPersistence
}=require(
    "./paisaruleMaturityPersistence.D521.cjs"
);

function createServerCollectionProjector(
    resolveVerifiedContract
){

    return async function project(
        loan,
        request,
        server
    ){

        if(isMatured(
            loan,request.receiptDate
        )){

            if(request.mode!=="MATURITY"){

                throw Error(
                    "MATURITY_SETTLEMENT_REQUIRED"
                );
            }

            if(typeof resolveVerifiedContract
                !=="function"){

                throw Error(
                    "MATURITY_CONTRACT_RESOLVER_REQUIRED"
                );
            }

            const contract=
                await resolveVerifiedContract(
                    loan,
                    request.receiptDate
                );

            return projectMaturityForPersistence(
                loan,
                request,
                server,
                contract
            );
        }

        if(request.mode==="MATURITY"){

            throw Error(
                "MATURITY_NOT_EXPIRED"
            );
        }

        if(request.mode==="MANUAL"){

            return require(
                "./paisaruleManualCollectionAuthority.D521.cjs"
            ).projectVerifiedManual(
                loan,request,server,true
            );
        }

        return projectCollectionForPersistence(
            loan,
            request,
            server
        );
    };
}

module.exports={
    createServerCollectionProjector
};
