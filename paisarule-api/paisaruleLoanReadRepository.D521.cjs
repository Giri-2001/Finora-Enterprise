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

function createLoanReadRepository({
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


    function validCustomerId(value){

        return typeof value==="string" &&
            /^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(value);
    }

    function exactInput(input,keys){

        if(
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            Object.keys(input).length!==keys.length ||
            !keys.every(key=>
                Object.prototype.hasOwnProperty.call(
                    input,key
                )
            )
        ){

            fail("INVALID_LOAN_READ_INPUT");
        }
    }

    function validateStoredLoan(row){

        const loan=row.loan_payload;

        if(
            !loan ||
            typeof loan!=="object" ||
            Array.isArray(loan) ||
            loan.id!==row.loan_id ||
            loan.loanNumber!==row.loan_number ||
            loan.customerId!==row.customer_id ||
            !UUID.test(loan.id) ||
            !validCustomerId(loan.customerId) ||
            typeof loan.amount!=="number" ||
            !Number.isFinite(loan.amount) ||
            loan.amount<=0 ||
            typeof loan.outstanding!=="number" ||
            !Number.isFinite(loan.outstanding) ||
            loan.outstanding<0 ||
            !Array.isArray(loan.schedule)
        ){

            fail("INCONSISTENT_STORED_LOAN");
        }

        // PAISARULE HF1: authoritative immutable creation time.
        // Never trust a timestamp supplied inside loan_payload.

        const created=row.created_at;

        if(
            !(created instanceof Date) &&
            (
                typeof created!=="string" ||
                !/(?:Z|[+-][0-9]{2}:?[0-9]{2})$/i.test(created)
            )
        ){
            fail("INVALID_SERVER_LOAN_CREATION_TIME");
        }

        const timestamp=new Date(created);

        if(!Number.isFinite(timestamp.getTime())){
            fail("INVALID_SERVER_LOAN_CREATION_TIME");
        }

        return {
            ...loan,
            createdAt:timestamp.toISOString()
        };
    }

    async function listCustomerLoans(input){

        exactInput(input,[
            "customerId",
            "page",
            "pageSize"
        ]);

        if(
            !validCustomerId(input.customerId) ||
            !Number.isSafeInteger(input.page) ||
            input.page<1 ||
            input.page>100000 ||
            !Number.isSafeInteger(input.pageSize) ||
            input.pageSize<1 ||
            input.pageSize>25
        ){

            fail("INVALID_LOAN_READ_PAGINATION");
        }

        await verifyTransaction();

        const offset=
            (input.page-1)*input.pageSize;

        const result=await client.query(`

            SELECT

                loan_id,

                loan_number,

                customer_id,

                created_at,

                loan_payload

            FROM public.paisarule_loans

            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND customer_id=$4

            ORDER BY loan_number DESC

            LIMIT $5 OFFSET $6

        `,[
            ...tenant,
            input.customerId,
            input.pageSize+1,
            offset
        ]);

        const hasMore=
            result.rows.length>input.pageSize;

        const loans=result.rows
            .slice(0,input.pageSize)
            .map(validateStoredLoan);


        // PAISARULE T140 - Read-only numbering preview.
        const numbering=await client.query(`
            SELECT GREATEST(
                COALESCE((
                    SELECT max(last_issued_number)
                    FROM public.paisarule_loan_series
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND customer_id=$4
                ),0),
                COALESCE((
                    SELECT max(right(loan_number,3)::integer)
                    FROM public.paisarule_loans
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND customer_id=$4
                      AND loan_number ~
                        '^(PAISA|FIN)-LOAN-([A-Z0-9]+-){0,2}[0-9]{6}-[0-9]{3}$'
                ),0)
            ) AS highest
        `,[...tenant,input.customerId]);

        const highestSequence=Number(
            numbering.rows[0]?.highest
        );

        if (
            !Number.isSafeInteger(highestSequence) ||
            highestSequence<0 ||
            highestSequence>999
        ) {
            fail("INVALID_LOAN_SEQUENCE");
        }

        const nextLoanNumber=
            highestSequence===999
                ? null
                : "PAISA-LOAN-"+
                    input.customerId.slice(-6)+"-"+
                    String(highestSequence+1).padStart(3,"0");

        return {

            customerId:input.customerId,
            nextLoanNumber,

            page:input.page,

            pageSize:input.pageSize,

            hasMore,

            loans
        };
    }

    async function listBranchLoans(input){

        exactInput(input,["page","pageSize"]);

        if(
            !Number.isSafeInteger(input.page) ||
            input.page<1 ||
            input.page>100000 ||
            !Number.isSafeInteger(input.pageSize) ||
            input.pageSize<1 ||
            input.pageSize>25
        ){

            fail("INVALID_LOAN_READ_PAGINATION");
        }

        await verifyTransaction();

        const offset=(input.page-1)*input.pageSize;

        const result=await client.query(`

            WITH scoped AS MATERIALIZED (

                SELECT
                    loan_id,
                    loan_number,
                    customer_id,
                    created_at,
                    loan_payload

                FROM public.paisarule_loans

                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
            ),

            page_rows AS (

                SELECT *
                FROM scoped

                ORDER BY loan_number DESC, loan_id DESC

                LIMIT $4 OFFSET $5
            )

            SELECT

                (SELECT count(*) FROM scoped)::text
                    AS total_count,

                COALESCE(

                    (
                        SELECT jsonb_agg(
                            to_jsonb(p)
                            ORDER BY
                                p.loan_number DESC,
                                p.loan_id DESC
                        )
                        FROM page_rows p
                    ),

                    '[]'::jsonb

                ) AS records

        `,[
            ...tenant,
            input.pageSize,
            offset
        ]);

        if(result.rows.length!==1){

            fail("INVALID_BRANCH_LOAN_RESULT");
        }

        const row=result.rows[0];

        const totalCount=Number(row.total_count);

        if(
            !Number.isSafeInteger(totalCount) ||
            totalCount<0 ||
            !Array.isArray(row.records) ||
            row.records.length!==
                Math.min(
                    input.pageSize,
                    Math.max(0,totalCount-offset)
                )
        ){

            fail("INCONSISTENT_BRANCH_LOAN_COUNT");
        }

        const loans=row.records.map(
            validateStoredLoan
        );

        const ids=new Set(
            loans.map(loan=>loan.id)
        );

        if(ids.size!==loans.length){

            fail("DUPLICATE_BRANCH_LOAN_RECORD");
        }

        return {

            page:input.page,

            pageSize:input.pageSize,

            totalCount,

            totalPages:Math.ceil(
                totalCount/input.pageSize
            ),

            hasMore:
                offset+loans.length<totalCount,

            loans
        };
    }

    async function getLoan(input){

        exactInput(input,["loanId"]);

        if(
            typeof input.loanId!=="string" ||
            !UUID.test(input.loanId)
        ){

            fail("INVALID_LOAN_READ_ID");
        }

        await verifyTransaction();

        const result=await client.query(`

            SELECT

                loan_id,

                loan_number,

                customer_id,

                created_at,

                loan_payload

            FROM public.paisarule_loans

            WHERE owner_id=$1
              AND business_id=$2
              AND branch_id=$3
              AND loan_id=$4

            LIMIT 2

        `,[
            ...tenant,
            input.loanId
        ]);

        if(result.rows.length===0){

            return {
                status:"NOT_FOUND",
                loanId:input.loanId
            };
        }

        if(result.rows.length!==1){

            fail("AMBIGUOUS_LOAN_RECORD");
        }

        return {

            status:"FOUND",

            loanId:input.loanId,

            loan:validateStoredLoan(
                result.rows[0]
            )
        };
    }

    return Object.freeze({

        listCustomerLoans,
        listBranchLoans,

        getLoan
    });
}

module.exports=Object.freeze({

    createLoanReadRepository
});
