"use strict";

// PAISARULE D521 TASK H.
// Internal final Loan runtime composition.
// Must only be called after signed gateway admission.
// No HTTP registration or automatic release.

function fail(code){

    const error=new Error(code);
    error.code=code;
    throw error;
}

function disabled(reason){

    return Object.freeze({

        enabled:false,
        reason,

        async execute(){

            fail(reason);
        }
    });
}

function createLoanFinalRuntime(options={}){

    const {
        pool,
        assertDatabaseIdentity,
        authorizeOwnerWrite,
        resolveCustomer,
        isReleased,
        modules
    }=options;

    if(typeof isReleased!=="function"){

        return disabled(
            "FINAL_LOAN_RELEASE_AUTHORITY_MISSING"
        );
    }

    if(typeof authorizeOwnerWrite!=="function"){

        return disabled(
            "FINAL_LOAN_OWNER_WRITE_AUTHORITY_MISSING"
        );
    }

    if(typeof resolveCustomer!=="function"){

        return disabled(
            "FINAL_LOAN_CUSTOMER_ADAPTER_MISSING"
        );
    }

    if(typeof pool?.connect!=="function" ||
       typeof assertDatabaseIdentity!=="function"){

        return disabled(
            "FINAL_LOAN_DATABASE_AUTHORITY_MISSING"
        );
    }

    const dependencies=modules||{

        ...require(
            "./paisaruleLoanSessionAuthority.D521.js"
        ),

        ...require(
            "./paisaruleLoanFinalTransaction.D521.cjs"
        ),

        ...require(
            "./paisaruleLoanFinalCommitRepository.D521.js"
        ),

        ...require(
            "./paisaruleLoanFinancialBuilder.D521.cjs"
        ),

        ...require(
            "./paisaruleLoanScheduleEngine.D521.cjs"
        )
    };

    const authority=
        dependencies.createLoanSessionAuthority({

        assertDatabaseIdentity,

        async authorizeOperation(
            client,scope,operation
        ){

            if(await isReleased()!==true ||
               operation!=="FINAL_COMMIT" ||
               scope?.role!=="OWNER"){

                return {
                    readAllowed:false,
                    writeAllowed:false
                };
            }

            // Owner-authorized release:
            // Paid Subscription is deferred.
            // Existing server write policy remains mandatory.

            const allowed=
                await authorizeOwnerWrite(
                    client,scope,operation
                )===true;

            return {

                readAllowed:true,
                writeAllowed:allowed
            };
        }
    });

    const builder=
        dependencies.createLoanFinancialBuilder({

            generateSchedule:
                dependencies.generateSchedule,

            resolveCustomer
        });

    const executeTransaction=
        dependencies.createLoanFinalTransaction({

        pool,

        async authenticateAndAuthorize({
            client,session,operation
        }){

            if(await isReleased()!==true){

                fail("FINAL_LOAN_NOT_RELEASED");
            }

            if(operation!=="FINAL_COMMIT" ||
               typeof session?.authorization!=="string"){

                fail("FINAL_LOAN_SESSION_REQUIRED");
            }

            const verified=
                await authority.authenticateTransaction(
                    client,
                    session.authorization,
                    operation,
                    session.expectedScope
                );

            if(await isReleased()!==true){

                fail("FINAL_LOAN_NOT_RELEASED");
            }

            return Object.freeze({

                authenticated:
                    verified.authenticated===true,

                sessionActive:
                    verified.authenticated===true,

                authorized:
                    verified.authorized===true,

                writeAllowed:
                    verified.writeAllowed===true,

                ownerWritePolicyApproved:
                    verified.writeAllowed===true,

                releaseApproved:true,

                scope:verified.scope
            });
        },

        createRepository({client,scope}){

            return dependencies
                .createLoanFinalCommitRepository({

                    client,
                    scope,
                    buildValidatedLoan:builder
                });
        }
    });

    async function execute({
        authorization,
        request,
        expectedScope
    }={}){

        if(await isReleased()!==true){

            fail("FINAL_LOAN_NOT_RELEASED");
        }

        if(typeof authorization!=="string" ||
           !/^Bearer [a-f0-9]{64}$/.test(
               authorization
           )){

            fail("FINAL_LOAN_SESSION_REQUIRED");
        }

        if(!request ||
           typeof request!=="object" ||
           Array.isArray(request) ||
           Object.keys(request).length!==3 ||
           Object.keys(request).some(key=>
               ![
                   "draftId",
                   "requestId",
                   "revision"
               ].includes(key)
           )){

            fail("INVALID_FINAL_LOAN_REQUEST_FIELDS");
        }

        return executeTransaction({

            session:Object.freeze({
                authorization,
                expectedScope
            }),

            request:Object.freeze({
                draftId:request.draftId,
                requestId:request.requestId,
                revision:request.revision
            })
        });
    }

    return Object.freeze({

        enabled:true,
        execute
    });
}

module.exports=Object.freeze({

    createLoanFinalRuntime
});