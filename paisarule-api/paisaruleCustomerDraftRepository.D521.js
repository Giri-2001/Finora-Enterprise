"use strict";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function validUuid(value) {

    return typeof value === "string" &&
        UUID.test(value);
}

function plainObject(value) {

    return value !== null &&
        typeof value === "object" &&
        !Array.isArray(value) &&
        Object.getPrototypeOf(value) ===
            Object.prototype;
}

const FORBIDDEN = new Set([
    "__proto__",
    "prototype",
    "constructor",
    "ownerId",
    "businessId",
    "branchId",
    "customerId",
    "createdAt",
    "updatedAt",
    "audit"
]);

function validatePatch(input) {

    if (
        !plainObject(input) ||
        Object.keys(input).sort().join(",") !==
            "currentStep,draftId,patch,revision" ||
        !validUuid(input.draftId) ||
        !Number.isSafeInteger(input.revision) ||
        input.revision < 0 ||
        !Number.isInteger(input.currentStep) ||
        input.currentStep < 1 ||
        input.currentStep > 3 ||
        !plainObject(input.patch) ||
        Object.keys(input.patch).length === 0
    ) {

        throw Error("INVALID_CUSTOMER_DRAFT_PATCH");
    }

    function inspect(value,depth=0) {

        if (depth > 8) {

            throw Error("DRAFT_STRUCTURE_TOO_DEEP");
        }

        if (typeof value === "string") {

            if (/^(data:|blob:)/i.test(value.trim())) {

                throw Error("BINARY_MEDIA_NOT_ALLOWED");
            }

            return;
        }

        if (value === null ||
            typeof value === "boolean" ||
            (
                typeof value === "number" &&
                Number.isFinite(value)
            )) {

            return;
        }

        if (Array.isArray(value)) {

            for (const item of value) {

                inspect(item,depth+1);
            }

            return;
        }

        if (!plainObject(value)) {

            throw Error("INVALID_DRAFT_VALUE");
        }

        for (const [key,item] of Object.entries(value)) {

            if (FORBIDDEN.has(key)) {

                throw Error("UNTRUSTED_DRAFT_FIELD");
            }

            inspect(item,depth+1);
        }
    }

    inspect(input.patch);

    const serialized =
        JSON.stringify(input.patch);

    if (
        Buffer.byteLength(serialized,"utf8") >
        2048
    ) {

        throw Error("DRAFT_PATCH_BUDGET_EXCEEDED");
    }

    return {

        draftId:input.draftId.toLowerCase(),

        revision:input.revision,

        currentStep:input.currentStep,

        patch:serialized

    };
}

function createCustomerDraftRepository({

    pool,

    assertDatabaseIdentity,

    authorizeTransaction,

    retentionSeconds

} = {}) {

    if (
        !pool ||
        typeof pool.connect !== "function" ||
        typeof assertDatabaseIdentity !== "function" ||
        typeof authorizeTransaction !== "function" ||
        !Number.isSafeInteger(retentionSeconds) ||
        retentionSeconds < 1
    ) {

        throw Error("DRAFT_DEPENDENCIES_REQUIRED");
    }

    async function transaction(
        authority,
        operation
    ) {

        const client = await pool.connect();

        let started = false;
        let discard = false;

        try {

            await client.query("BEGIN");

            started = true;

            await assertDatabaseIdentity(client);

            await client.query(
                "SET LOCAL search_path = pg_catalog, public"
            );

            await client.query(
                "SET LOCAL statement_timeout = '8s'"
            );

            await client.query(
                "SET LOCAL lock_timeout = '3s'"
            );

            const runtime = await client.query(`
                SELECT current_user AS role,
                       rolsuper,
                       rolbypassrls,
                       pg_has_role(
                           current_user,
                           'paisarule_api_runtime',
                           'USAGE'
                       ) AS inherited
                FROM pg_roles
                WHERE rolname=current_user
            `);

            const role = runtime.rows[0];

            if (
                runtime.rowCount !== 1 ||
                role.role !== "paisarule_api_login" ||
                role.rolsuper ||
                role.rolbypassrls ||
                role.inherited !== true
            ) {

                throw Error("UNSAFE_DRAFT_RUNTIME");
            }

            const scope =
                await authorizeTransaction(
                    client,authority
                );

            if (
                scope?.role !== "OWNER" ||
                !validUuid(scope.ownerId) ||
                !validUuid(scope.businessId) ||
                !validUuid(scope.branchId)
            ) {

                throw Error("DRAFT_AUTHORIZATION_DENIED");
            }

            const tenant = [

                scope.ownerId,

                scope.businessId,

                scope.branchId

            ];

            await client.query(`
                SELECT
                    set_config(
                        'paisarule.owner_id',$1,true
                    ),
                    set_config(
                        'paisarule.business_id',$2,true
                    ),
                    set_config(
                        'paisarule.branch_id',$3,true
                    )
            `,tenant);

            const result =
                await operation(client,tenant);

            await client.query("COMMIT");

            started = false;

            return result;

        } catch(error) {

            if (started) {

                try {

                    await client.query("ROLLBACK");

                } catch {

                    discard = true;
                }
            }

            throw error;

        } finally {

            client.release(discard);
        }
    }

    async function startEditDraft(authority,input) {

        if (
            !plainObject(input) ||
            Object.keys(input).sort().join(",") !==
                "customerId,customerRevision,draftId" ||
            !validUuid(input.draftId) ||
            typeof input.customerId !== "string" ||
            input.customerId.length > 256 ||
            !/^PAISA-CUS-(?!000000$)[0-9]{6}$/
                .test(input.customerId) ||
            !Number.isSafeInteger(input.customerRevision) ||
            input.customerRevision < 1
        ) {
            throw Error("INVALID_EDIT_DRAFT_INTENT");
        }

        const draftId=input.draftId.toLowerCase();

        return transaction(
            authority,
            async(client,tenant)=>{

                const target=await client.query(`
                    SELECT customer_id,revision,profile
                    FROM public.paisarule_customers
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND customer_id=$4
                `,[...tenant,input.customerId]);

                if (
                    target.rowCount !== 1 ||
                    String(target.rows[0].revision) !==
                        String(input.customerRevision)
                ) {
                    throw Error("EDIT_CUSTOMER_REVISION_CONFLICT");
                }

                const profile=target.rows[0].profile;

                if (
                    profile?.identity?.customerId !==
                        input.customerId ||
                    profile.identity.businessId !== tenant[1] ||
                    profile.identity.branchId !== tenant[2] ||
                    profile.identity.isDeleted !== false ||
                    profile.identity.isActive !== true ||
                    profile.internal?.isArchived ||
                    profile.internal?.isDeleted
                ) {
                    throw Error("EDIT_CUSTOMER_UNAVAILABLE");
                }

                await client.query(`
                    INSERT INTO public.paisarule_customer_drafts (
                        owner_id,business_id,branch_id,
                        draft_id,revision,current_step,
                        draft_payload,expires_at,
                        edit_customer_id,edit_customer_revision
                    )
                    VALUES (
                        $1,$2,$3,$4,1,1,
                        '{}'::jsonb,
                        clock_timestamp() +
                            ($5::integer * interval '1 second'),
                        $6,$7
                    )
                    ON CONFLICT (
                        owner_id,business_id,branch_id,draft_id
                    ) DO NOTHING
                `,[
                    ...tenant,
                    draftId,
                    retentionSeconds,
                    input.customerId,
                    input.customerRevision
                ]);

                const result=await client.query(`
                    SELECT revision,
                           edit_customer_id,
                           edit_customer_revision,
                           expires_at > clock_timestamp() AS active
                    FROM public.paisarule_customer_drafts
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND draft_id=$4
                    FOR UPDATE
                `,[...tenant,draftId]);

                const row=result.rows[0];

                if (
                    result.rowCount !== 1 ||
                    row.active !== true ||
                    row.edit_customer_id !== input.customerId ||
                    String(row.edit_customer_revision) !==
                        String(input.customerRevision)
                ) {
                    throw Error("EDIT_DRAFT_BINDING_CONFLICT");
                }

                const committed=await client.query(`
                    SELECT request_id
                    FROM public.paisarule_customer_save_requests
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND draft_id=$4
                      AND status='COMMITTED'
                `,[...tenant,draftId]);

                if (committed.rowCount !== 0) {
                    throw Error("EDIT_DRAFT_ALREADY_COMMITTED");
                }

                return {
                    success:true,
                    status:"EDIT_DRAFT_READY",
                    draftId,
                    customerId:input.customerId,
                    customerRevision:input.customerRevision,
                    revision:Number(row.revision)
                };
            }
        );
    }

    async function recoverEditDraft(authority,input) {

        if (
            !plainObject(input) ||
            Object.keys(input).sort().join(",") !==
                "customerId,draftId" ||
            !validUuid(input.draftId) ||
            typeof input.customerId !== "string" ||
            !/^PAISA-CUS-(?!000000$)[0-9]{6}$/
                .test(input.customerId) ||
            input.customerId.length > 256
        ) {
            throw Error("INVALID_EDIT_RECOVERY_INTENT");
        }

        const draftId=input.draftId.toLowerCase();

        return transaction(
            authority,
            async(client,tenant)=>{

                const result=await client.query(`
                    SELECT
                        d.draft_id,
                        d.revision,
                        d.current_step,
                        d.draft_payload,
                        d.edit_customer_id,
                        d.edit_customer_revision,
                        d.expires_at > clock_timestamp()
                            AS active,
                        s.request_id,
                        s.customer_id AS committed_customer_id
                    FROM public.paisarule_customer_drafts d
                    LEFT JOIN public
                        .paisarule_customer_save_requests s
                      ON s.owner_id=d.owner_id
                     AND s.business_id=d.business_id
                     AND s.branch_id=d.branch_id
                     AND s.draft_id=d.draft_id
                     AND s.operation='UPDATE'
                     AND s.status='COMMITTED'
                    WHERE d.owner_id=$1
                      AND d.business_id=$2
                      AND d.branch_id=$3
                      AND d.draft_id=$4
                      AND d.edit_customer_id=$5
                `,[
                    ...tenant,
                    draftId,
                    input.customerId
                ]);

                if (result.rowCount === 0) {
                    return {
                        success:false,
                        status:"EDIT_DRAFT_NOT_FOUND"
                    };
                }

                if (result.rowCount !== 1) {
                    throw Error("EDIT_RECOVERY_AMBIGUOUS");
                }

                const row=result.rows[0];

                if (row.request_id) {

                    if (
                        row.committed_customer_id !==
                            input.customerId ||
                        !validUuid(row.request_id)
                    ) {
                        throw Error("EDIT_COMMIT_TARGET_MISMATCH");
                    }

                    return {
                        success:true,
                        status:"COMMITTED",
                        draftId,
                        customerId:row.committed_customer_id,
                        requestId:row.request_id
                    };
                }

                if (row.active !== true) {
                    return {
                        success:false,
                        status:"EDIT_DRAFT_EXPIRED"
                    };
                }

                const revision=Number(row.revision);

                const customerRevision=
                    Number(row.edit_customer_revision);

                if (
                    !Number.isSafeInteger(revision) ||
                    revision < 1 ||
                    !Number.isSafeInteger(customerRevision) ||
                    customerRevision < 1 ||
                    !Number.isInteger(row.current_step) ||
                    row.current_step < 1 ||
                    row.current_step > 3 ||
                    !plainObject(row.draft_payload)
                ) {
                    throw Error("INVALID_EDIT_RECOVERY_STATE");
                }

                return {
                    success:true,
                    status:"EDIT_DRAFT_RECOVERED",
                    draftId,
                    customerId:row.edit_customer_id,
                    customerRevision,
                    revision,
                    currentStep:row.current_step,
                    data:row.draft_payload
                };
            }
        );
    }

    async function discoverEditDrafts(authority,input) {

        if (
            !plainObject(input) ||
            Object.keys(input).join(",") !== "customerId" ||
            typeof input.customerId !== "string" ||
            !/^PAISA-CUS-(?!000000$)[0-9]{6}$/
                .test(input.customerId) ||
            input.customerId.length > 256
        ) {
            throw Error("INVALID_EDIT_DISCOVERY_INTENT");
        }

        return transaction(
            authority,
            async(client,tenant)=>{

                const result=await client.query(`
                    SELECT
                        d.draft_id,
                        d.revision,
                        d.current_step,
                        d.edit_customer_revision,
                        d.updated_at,
                        d.expires_at,
                        s.request_id,
                        s.customer_id
                    FROM public.paisarule_customer_drafts d
                    LEFT JOIN public
                        .paisarule_customer_save_requests s
                      ON s.owner_id=d.owner_id
                     AND s.business_id=d.business_id
                     AND s.branch_id=d.branch_id
                     AND s.draft_id=d.draft_id
                     AND s.operation='UPDATE'
                     AND s.status='COMMITTED'
                    WHERE d.owner_id=$1
                      AND d.business_id=$2
                      AND d.branch_id=$3
                      AND d.edit_customer_id=$4
                      AND (
                          d.expires_at > clock_timestamp()
                          OR s.request_id IS NOT NULL
                      )
                    ORDER BY d.updated_at DESC,d.draft_id
                    LIMIT 50
                `,[...tenant,input.customerId]);

                const drafts=result.rows.map(row=>{

                    const revision=Number(row.revision);
                    const customerRevision=
                        Number(row.edit_customer_revision);

                    if (
                        !validUuid(row.draft_id) ||
                        !Number.isSafeInteger(revision) ||
                        revision < 1 ||
                        !Number.isSafeInteger(customerRevision) ||
                        customerRevision < 1 ||
                        !Number.isInteger(row.current_step) ||
                        row.current_step < 1 ||
                        row.current_step > 3 ||
                        (
                            row.request_id &&
                            (
                                !validUuid(row.request_id) ||
                                row.customer_id !== input.customerId
                            )
                        )
                    ) {
                        throw Error("INVALID_EDIT_DRAFT_METADATA");
                    }

                    return {
                        draftId:row.draft_id,
                        customerId:input.customerId,
                        customerRevision,
                        revision,
                        currentStep:row.current_step,
                        updatedAt:row.updated_at,
                        expiresAt:row.expires_at,
                        requestId:row.request_id ?? null,
                        status:row.request_id
                            ? "COMMITTED"
                            : "UNFINISHED"
                    };
                });

                return {
                    success:true,
                    status:"EDIT_DRAFT_DISCOVERY_COMPLETE",
                    drafts,
                    resultLimit:50
                };
            }
        );
    }

    async function savePatch(
        authority,
        rawInput
    ) {

        const input = validatePatch(rawInput);

        return transaction(

            authority,

            async(client,tenant)=>{

                let result;

                if (input.revision > 0) {

                    const locked = await client.query(`
                        SELECT revision
                        FROM public.paisarule_customer_drafts
                        WHERE owner_id=$1
                          AND business_id=$2
                          AND branch_id=$3
                          AND draft_id=$4
                        FOR UPDATE
                    `,[...tenant,input.draftId]);

                    if (
                        locked.rowCount !== 1 ||
                        String(locked.rows[0].revision) !==
                            String(input.revision)
                    ) {
                        return {
                            success:false,
                            status:"REVISION_CONFLICT",
                            draftId:input.draftId
                        };
                    }
                }

                if (input.revision === 0) {

                    result = await client.query(`
                        INSERT INTO
                            public.paisarule_customer_drafts (
                                owner_id,
                                business_id,
                                branch_id,
                                draft_id,
                                revision,
                                current_step,
                                draft_payload,
                                expires_at
                            )
                        VALUES (
                            $1,$2,$3,$4,1,$5,$6::jsonb,
                            clock_timestamp() +
                            ($7::integer * interval '1 second')
                        )
                        ON CONFLICT (
                            owner_id,
                            business_id,
                            branch_id,
                            draft_id
                        ) DO NOTHING
                        RETURNING revision,current_step
                    `,[
                        ...tenant,
                        input.draftId,
                        input.currentStep,
                        input.patch,
                        retentionSeconds
                    ]);

                } else {

                    result = await client.query(`
                        UPDATE
                            public.paisarule_customer_drafts d
                        SET revision=d.revision+1,
                            current_step=$6,
                            draft_payload=
                                d.draft_payload || $7::jsonb,
                            updated_at=clock_timestamp(),
                            expires_at=
                                clock_timestamp() +
                                ($8::integer * interval '1 second')
                        WHERE d.owner_id=$1
                          AND d.business_id=$2
                          AND d.branch_id=$3
                          AND d.draft_id=$4
                          AND d.revision=$5
                          AND d.expires_at >
                              clock_timestamp()
                          AND NOT EXISTS (
                              SELECT 1
                              FROM public
                                  .paisarule_customer_save_requests s
                              WHERE s.owner_id=d.owner_id
                                AND s.business_id=d.business_id
                                AND s.branch_id=d.branch_id
                                AND s.draft_id=d.draft_id
                                AND s.operation IN ('CREATE','UPDATE')
                                AND s.status='COMMITTED'
                          )
                        RETURNING revision,current_step
                    `,[
                        ...tenant,
                        input.draftId,
                        input.revision,
                        input.currentStep,
                        input.patch,
                        retentionSeconds
                    ]);
                }

                if (result.rowCount !== 1) {

                    return {

                        success:false,

                        status:"REVISION_CONFLICT",

                        draftId:input.draftId

                    };
                }

                const revision =
                    Number(result.rows[0].revision);

                if (
                    !Number.isSafeInteger(revision) ||
                    revision < 1
                ) {

                    throw Error("DRAFT_REVISION_INVALID");
                }

                return {

                    success:true,

                    status:"DRAFT_SAVED",

                    draftId:input.draftId,

                    revision,

                    currentStep:
                        result.rows[0].current_step

                };
            }
        );
    }

    async function cancelDraft(authority,input) {

        if (
            !plainObject(input) ||
            Object.keys(input).sort().join(",") !==
                "draftId,revision" ||
            !validUuid(input.draftId) ||
            !Number.isSafeInteger(input.revision) ||
            input.revision < 1
        ) {
            throw Error("INVALID_DRAFT_CANCEL_INTENT");
        }

        const draftId=input.draftId.toLowerCase();

        return transaction(
            authority,
            async(client,tenant)=>{

                const locked=await client.query(`
                    SELECT revision,
                           expires_at <= clock_timestamp()
                               AS expired,
                           draft_payload = '{}'::jsonb
                               AS cleared
                    FROM public.paisarule_customer_drafts
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND draft_id=$4
                    FOR UPDATE
                `,[...tenant,draftId]);

                if (locked.rowCount !== 1) {
                    return {
                        success:false,
                        status:"DRAFT_NOT_FOUND",
                        draftId
                    };
                }

                const committed=await client.query(`
                    SELECT request_id
                    FROM public.paisarule_customer_save_requests
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND draft_id=$4
                      AND status='COMMITTED'
                `,[...tenant,draftId]);

                if (committed.rowCount !== 0) {
                    return {
                        success:false,
                        status:"DRAFT_ALREADY_COMMITTED",
                        draftId
                    };
                }

                const row=locked.rows[0];
                const revision=Number(row.revision);

                if (!Number.isSafeInteger(revision)) {
                    throw Error("INVALID_CANCEL_REVISION");
                }

                if (
                    row.expired===true &&
                    row.cleared===true &&
                    revision===input.revision+1
                ) {
                    return {
                        success:true,
                        status:"DRAFT_CANCELLED",
                        draftId,
                        revision
                    };
                }

                if (revision!==input.revision) {
                    return {
                        success:false,
                        status:"REVISION_CONFLICT",
                        draftId
                    };
                }

                const cancelled=await client.query(`
                    UPDATE public.paisarule_customer_drafts d
                    SET draft_payload='{}'::jsonb,
                        current_step=1,
                        revision=d.revision+1,
                        updated_at=clock_timestamp(),
                        expires_at=clock_timestamp()
                    WHERE d.owner_id=$1
                      AND d.business_id=$2
                      AND d.branch_id=$3
                      AND d.draft_id=$4
                      AND d.revision=$5
                      AND NOT EXISTS (
                          SELECT 1
                          FROM public.paisarule_customer_save_requests s
                          WHERE s.owner_id=d.owner_id
                            AND s.business_id=d.business_id
                            AND s.branch_id=d.branch_id
                            AND s.draft_id=d.draft_id
                            AND s.status='COMMITTED'
                      )
                    RETURNING revision
                `,[...tenant,draftId,input.revision]);

                if (cancelled.rowCount!==1) {
                    throw Error("DRAFT_CANCEL_NOT_CONFIRMED");
                }

                return {
                    success:true,
                    status:"DRAFT_CANCELLED",
                    draftId,
                    revision:Number(cancelled.rows[0].revision)
                };
            }
        );
    }

    async function discoverDrafts(authority) {

        return transaction(
            authority,
            async(client,tenant)=>{

                const result = await client.query(`
                    SELECT
                        d.draft_id,
                        d.revision,
                        d.current_step,
                        d.updated_at,
                        d.expires_at,
                        s.customer_id,
                        s.request_id
                    FROM public.paisarule_customer_drafts d
                    LEFT JOIN public
                        .paisarule_customer_save_requests s
                      ON s.owner_id=d.owner_id
                     AND s.business_id=d.business_id
                     AND s.branch_id=d.branch_id
                     AND s.draft_id=d.draft_id
                     AND s.operation='CREATE'
                     AND s.status='COMMITTED'
                    WHERE d.owner_id=$1
                      AND d.business_id=$2
                      AND d.branch_id=$3
                      AND d.edit_customer_id IS NULL
                      AND d.expires_at > clock_timestamp()
                    ORDER BY d.updated_at DESC,
                             d.draft_id
                    LIMIT 50
                `,tenant);

                const drafts = result.rows.map(row=>{

                    const revision = Number(row.revision);

                    if (
                        !validUuid(row.draft_id) ||
                        !Number.isSafeInteger(revision) ||
                        revision < 1 ||
                        !Number.isInteger(row.current_step) ||
                        row.current_step < 1 ||
                        row.current_step > 3
                    ) {
                        throw Error("INVALID_DRAFT_METADATA");
                    }

                    return {
                        draftId:row.draft_id,
                        revision,
                        currentStep:row.current_step,
                        updatedAt:row.updated_at,
                        expiresAt:row.expires_at,
                        status:row.customer_id
                            ? "COMMITTED"
                            : "UNFINISHED",
                        customerId:row.customer_id ?? null,
                        requestId:row.request_id ?? null
                    };
                });

                return {
                    success:true,
                    status:"DRAFT_DISCOVERY_COMPLETE",
                    drafts,
                    resultLimit:50
                };
            }
        );
    }

    async function recoverDraft(
        authority,
        draftId
    ) {

        if (!validUuid(draftId)) {

            throw Error("INVALID_DRAFT_ID");
        }

        return transaction(

            authority,

            async(client,tenant)=>{

                const result = await client.query(`
                    SELECT
                        d.draft_id,
                        d.revision,
                        d.current_step,
                        d.draft_payload,
                        d.updated_at,
                        s.customer_id,
                        s.request_id
                    FROM public
                        .paisarule_customer_drafts d
                    LEFT JOIN public
                        .paisarule_customer_save_requests s
                      ON s.owner_id=d.owner_id
                     AND s.business_id=d.business_id
                     AND s.branch_id=d.branch_id
                     AND s.draft_id=d.draft_id
                     AND s.operation='CREATE'
                     AND s.status='COMMITTED'
                    WHERE d.owner_id=$1
                      AND d.business_id=$2
                      AND d.branch_id=$3
                      AND d.draft_id=$4
                      AND d.edit_customer_id IS NULL
                      AND (
                          d.expires_at >
                              clock_timestamp()
                          OR s.customer_id IS NOT NULL
                      )
                `,[...tenant,draftId]);

                if (result.rowCount === 0) {

                    return {

                        success:false,

                        status:"DRAFT_NOT_FOUND"

                    };
                }

                if (result.rowCount !== 1) {

                    throw Error("DRAFT_RECOVERY_AMBIGUOUS");
                }

                const row = result.rows[0];

                if (row.customer_id) {

                    return {

                        success:true,

                        status:"COMMITTED",

                        customerId:row.customer_id,

                        requestId:row.request_id

                    };
                }

                const revision = Number(row.revision);

                if (
                    !Number.isSafeInteger(revision) ||
                    revision < 1
                ) {

                    throw Error("DRAFT_REVISION_INVALID");
                }

                return {

                    success:true,

                    status:"DRAFT_RECOVERED",

                    draftId:row.draft_id,

                    revision,

                    currentStep:row.current_step,

                    data:row.draft_payload

                };
            }
        );
    }

    return Object.freeze({

        startEditDraft,
        recoverEditDraft,
        discoverEditDrafts,
        savePatch,

        recoverDraft,
        cancelDraft,
        discoverDrafts
    });
}

module.exports = Object.freeze({

    validatePatch,

    createCustomerDraftRepository

});