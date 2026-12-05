"use strict";

const {createHash}=require("node:crypto");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

function fail(code){

    const error=Error(code);

    error.code=code;

    throw error;
}

function canonical(value){

    if(Array.isArray(value)){

        return "["+
            value.map(canonical).join(",")+
            "]";
    }

    if(value!==null &&
       typeof value==="object"){

        return "{"+
            Object.keys(value).sort().map(
                key=>JSON.stringify(key)+":"+
                    canonical(value[key])
            ).join(",")+
            "}";
    }

    return JSON.stringify(value);
}

function fingerprint(value){

    return createHash("sha256")
        .update(canonical(value),"utf8")
        .digest("hex");
}

function createLoanRecoveryRepository({
    client,
    scope
}={}){

    if(
        typeof client?.query!=="function" ||
        scope?.role!=="OWNER" ||
        ![
            scope.ownerId,
            scope.businessId,
            scope.branchId
        ].every(value=>
            typeof value==="string" &&
            UUID.test(value)
        )
    ){

        fail("VERIFIED_LOAN_RECOVERY_SCOPE_REQUIRED");
    }

    const tenant=Object.freeze([
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ]);

    async function verifyTransaction(){

        const result=await client.query(`

            SELECT

                current_user AS role,

                r.rolsuper,

                r.rolbypassrls,

                pg_has_role(
                    current_user,
                    'paisarule_api_runtime',
                    'USAGE'
                ) AS inherited,

                current_setting(
                    'transaction_read_only'
                ) AS read_only,

                current_setting(
                    'paisarule.owner_id',true
                ) AS owner_id,

                current_setting(
                    'paisarule.business_id',true
                ) AS business_id,

                current_setting(
                    'paisarule.branch_id',true
                ) AS branch_id

            FROM pg_catalog.pg_roles r

            WHERE r.rolname=current_user
        `);

        const row=result.rows[0];

        if(
            result.rowCount!==1 ||
            !row ||
            row.role!=="paisarule_api_login" ||
            row.rolsuper!==false ||
            row.rolbypassrls!==false ||
            row.inherited!==true ||
            row.read_only!=="on" ||
            row.owner_id!==tenant[0] ||
            row.business_id!==tenant[1] ||
            row.branch_id!==tenant[2]
        ){

            fail("UNSAFE_LOAN_RECOVERY_TRANSACTION");
        }
    }

    async function listCommittedConfirmations(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==1 ||
            !Number.isSafeInteger(input.limit) ||
            input.limit<1 ||
            input.limit>25
        ){

            fail("INVALID_COMMITTED_DISCOVERY_REQUEST");
        }

        await verifyTransaction();

        const result=await client.query(`

            SELECT draft_id

            FROM public.paisarule_loan_drafts

            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND status='COMMITTED'
              AND mode='STANDARD'

            ORDER BY updated_at DESC, draft_id DESC

            LIMIT $4

        `,[

            ...tenant,

            input.limit+1
        ]);

        if(
            !Array.isArray(result.rows) ||
            result.rows.length>input.limit+1
        ){

            fail("INVALID_COMMITTED_DISCOVERY_RESULT");
        }

        const selected=result.rows.slice(
            0,input.limit
        );

        const confirmations=[];

        const seenDrafts=new Set();

        const seenLoans=new Set();

        for(const row of selected){

            if(
                typeof row.draft_id!=="string" ||
                !UUID.test(row.draft_id) ||
                seenDrafts.has(row.draft_id)
            ){

                fail("INVALID_COMMITTED_DISCOVERY_ID");
            }

            const confirmation=
                await getConfirmation({

                    draftId:row.draft_id
                });

            if(
                confirmation.status!=="COMMITTED" ||
                confirmation.draftId!==row.draft_id ||
                seenLoans.has(confirmation.loan.id)
            ){

                fail("INCONSISTENT_COMMITTED_DISCOVERY");
            }

            seenDrafts.add(row.draft_id);

            seenLoans.add(confirmation.loan.id);

            confirmations.push(
                Object.freeze({

                    draftId:confirmation.draftId,

                    requestId:confirmation.requestId,

                    originalRevision:
                        confirmation.originalRevision,

                    completedAt:
                        confirmation.completedAt,

                    loanId:confirmation.loan.id,

                    loanNumber:
                        confirmation.loan.loanNumber,

                    customerId:
                        confirmation.loan.customerId,

                    amount:confirmation.loan.amount
                })
            );
        }

        return Object.freeze({

            hasMore:result.rows.length>input.limit,

            confirmations:Object.freeze(
                confirmations
            )
        });
    }

    async function getConfirmation(input){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==1 ||
            typeof input.draftId!=="string" ||
            !UUID.test(input.draftId)
        ){

            fail("INVALID_LOAN_RECOVERY_REQUEST");
        }

        await verifyTransaction();

        const result=await client.query(`

            SELECT

                d.draft_id,

                d.status AS draft_status,

                d.revision AS current_revision,

                d.draft_payload,

                r.request_id,

                r.draft_revision,

                r.payload_sha256,

                r.status AS request_status,

                r.completed_at,

                r.loan_id,

                l.loan_id AS stored_loan_id,

                l.loan_number,

                l.customer_id,

                l.loan_payload

            FROM public.paisarule_loan_drafts d

            LEFT JOIN
                public.paisarule_loan_save_requests r

                ON r.owner_id=d.owner_id
                AND r.business_id=d.business_id
                AND r.branch_id=d.branch_id
                AND r.draft_id=d.draft_id

            LEFT JOIN public.paisarule_loans l

                ON l.owner_id=d.owner_id
                AND l.business_id=d.business_id
                AND l.branch_id=d.branch_id
                AND l.loan_id=r.loan_id
                AND l.source_draft_id=d.draft_id

            WHERE d.owner_id=$1
              AND d.business_id=$2
              AND d.branch_id=$3
              AND d.draft_id=$4

        `,[...tenant,input.draftId]);

        if(result.rowCount===0){

            return Object.freeze({

                status:"NOT_FOUND",

                draftId:input.draftId
            });
        }

        if(result.rowCount!==1){

            fail("LOAN_RECOVERY_IDENTITY_CONFLICT");
        }

        const row=result.rows[0];

        if(row.draft_id!==input.draftId){

            fail("LOAN_RECOVERY_IDENTITY_CONFLICT");
        }

        const revision=Number(
            row.current_revision
        );

        if(
            !Number.isSafeInteger(revision) ||
            revision<1
        ){

            fail("LOAN_RECOVERY_INVALID_REVISION");
        }

        if(
            row.draft_status==="UNFINISHED" &&
            row.request_id===null &&
            row.stored_loan_id===null
        ){

            return Object.freeze({

                status:"UNFINISHED",

                draftId:input.draftId,

                revision
            });
        }

        if(
            row.draft_status!=="COMMITTED" ||
            row.request_status!=="COMMITTED" ||
            typeof row.request_id!=="string" ||
            !UUID.test(row.request_id) ||
            !Number.isSafeInteger(
                Number(row.draft_revision)
            ) ||
            Number(row.draft_revision)<1 ||
            Number(row.draft_revision)+1!==revision ||
            typeof row.loan_id!=="string" ||
            !UUID.test(row.loan_id) ||
            row.loan_id!==row.stored_loan_id ||
            !row.completed_at ||
            !Number.isFinite(
                new Date(row.completed_at).getTime()
            ) ||
            !row.draft_payload ||
            typeof row.draft_payload!=="object" ||
            row.payload_sha256!==
                fingerprint(row.draft_payload)
        ){

            fail("LOAN_RECOVERY_INCONSISTENT_STATE");
        }

        const loan=row.loan_payload;

        if(
            !loan ||
            typeof loan!=="object" ||
            Array.isArray(loan) ||
            loan.id!==row.loan_id ||
            loan.loanNumber!==row.loan_number ||
            loan.customerId!==row.customer_id ||
            loan.customerId!==
                row.draft_payload.customerId ||
            !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(
                loan.customerId
            ) ||
            !/^PAISA-LOAN-[0-9]{6}-[0-9]{3}$/.test(
                loan.loanNumber
            ) ||
            loan.loanNumber.endsWith("-000") ||
            loan.loanNumber.slice(11,17)!==
                loan.customerId.slice(-6) ||
            typeof loan.amount!=="number" ||
            !Number.isFinite(loan.amount) ||
            loan.amount<=0 ||
            !Array.isArray(loan.schedule) ||
            loan.schedule.length===0
        ){

            fail("LOAN_RECOVERY_INVALID_STORED_LOAN");
        }

        return Object.freeze({

            status:"COMMITTED",

            draftId:input.draftId,

            requestId:row.request_id,

            originalRevision:Number(
                row.draft_revision
            ),

            completedAt:new Date(
                row.completed_at
            ).toISOString(),

            loan:Object.freeze({
                ...loan
            })
        });
    }

    return Object.freeze({
        getConfirmation,
        listCommittedConfirmations
    });
}

module.exports=Object.freeze({
    createLoanRecoveryRepository
});