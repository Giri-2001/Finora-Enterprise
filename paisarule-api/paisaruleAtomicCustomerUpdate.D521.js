"use strict";

const { createHash } = require("node:crypto");

const {
    mergeCustomerEditSections
} = require("./paisaruleCustomerEditMerge.D521.js");

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function fail(code) {
    throw new Error(code);
}

function requireOne(result, code) {
    if (result.rowCount !== 1) {
        fail(code);
    }
    return result.rows[0];
}

function validateIntent(input) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).sort().join(",") !==
            "draftId,requestId,revision" ||
        !UUID.test(input.draftId) ||
        !UUID.test(input.requestId) ||
        !Number.isSafeInteger(input.revision) ||
        input.revision < 1
    ) {
        fail("INVALID_CUSTOMER_SAVE_INTENT");
    }

    return Object.freeze({
        draftId: input.draftId.toLowerCase(),
        requestId: input.requestId.toLowerCase(),
        revision: input.revision
    });
}


function validateUpdateIntent(input) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).sort().join(",") !==
            "customerId,customerRevision,draftId,requestId,revision" ||
        typeof input.customerId !== "string" ||
        input.customerId.length > 256 ||
        !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(input.customerId) ||
        !Number.isSafeInteger(input.customerRevision) ||
        input.customerRevision < 1
    ) {
        fail("INVALID_CUSTOMER_UPDATE_INTENT");
    }

    const base = validateIntent({
        draftId:input.draftId,
        requestId:input.requestId,
        revision:input.revision
    });

    return Object.freeze({
        ...base,
        customerId:input.customerId,
        customerRevision:input.customerRevision
    });
}

function createAtomicCustomerUpdateRepository({
    pool,
    assertDatabaseIdentity,
    authorizeTransaction,
    buildValidatedProfile,
    formatCustomerId,
    resolveVerifiedMedia
} = {}) {

    if (
        !pool ||
        typeof pool.connect !== "function" ||
        [
            assertDatabaseIdentity,
            authorizeTransaction,
            buildValidatedProfile,
            formatCustomerId,
            resolveVerifiedMedia
        ].some(fn => typeof fn !== "function")
    ) {
        fail("CUSTOMER_WRITE_DEPENDENCIES_REQUIRED");
    }

    async function updateCustomer(
        authorization,
        rawIntent
    ) {

        const intent = validateUpdateIntent(rawIntent);

        const client = await pool.connect();

        let discard = false;
        let transaction = false;

        try {

            await client.query("BEGIN");
            transaction = true;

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

            const runtime = requireOne(
                await client.query(`
                    SELECT current_user AS role,
                           rolsuper,
                           rolbypassrls,
                           pg_has_role(
                               current_user,
                               'paisarule_api_runtime',
                               'USAGE'
                           ) AS inherited
                    FROM pg_roles
                    WHERE rolname = current_user
                `),
                "CUSTOMER_RUNTIME_UNKNOWN"
            );

            if (
                runtime.role !== "paisarule_api_login" ||
                runtime.rolsuper ||
                runtime.rolbypassrls ||
                runtime.inherited !== true
            ) {
                fail("UNSAFE_CUSTOMER_WRITE_RUNTIME");
            }

            // Trusted server authority MUST validate and lock
            // active session, eligibility and write permission.

            const scope = await authorizeTransaction(
                client,
                authorization
            );

            if (
                !scope ||
                scope.role !== "OWNER" ||
                !UUID.test(scope.ownerId) ||
                !UUID.test(scope.businessId) ||
                !UUID.test(scope.branchId)
            ) {
                fail("CUSTOMER_WRITE_NOT_AUTHORIZED");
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
            `, tenant);

            // One immutable edit operation per dedicated draft.

            const draft = requireOne(
                await client.query(`
                    SELECT revision,
                           edit_customer_id,
                           edit_customer_revision,
                           draft_payload,
                           expires_at > clock_timestamp() AS active
                    FROM public.paisarule_customer_drafts
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND draft_id=$4
                    FOR UPDATE
                `,[...tenant,intent.draftId]),
                "CUSTOMER_UPDATE_DRAFT_NOT_FOUND"
            );

            if (
                draft.edit_customer_id !== intent.customerId ||
                String(draft.edit_customer_revision) !==
                    String(intent.customerRevision)
            ) {
                fail("CUSTOMER_UPDATE_DRAFT_TARGET_MISMATCH");
            }

            const previous = await client.query(`
                SELECT request_id,
                       draft_id,
                       draft_revision,
                       operation,
                       status,
                       customer_id,
                       payload_sha256
                FROM public.paisarule_customer_save_requests
                WHERE owner_id=$1
                  AND business_id=$2
                  AND branch_id=$3
                  AND (
                      request_id=$4
                      OR draft_id=$5
                  )
                FOR UPDATE
            `,[
                ...tenant,
                intent.requestId,
                intent.draftId
            ]);

            const intentDigest = createHash("sha256")
                .update(JSON.stringify([
                    "CUSTOMER_UPDATE_V1",
                    intent.draftId,
                    intent.revision,
                    intent.customerId,
                    intent.customerRevision
                ]),"utf8")
                .digest("hex");

            if (previous.rowCount > 0) {

                if (previous.rowCount !== 1) {
                    fail("CUSTOMER_UPDATE_REQUEST_CONFLICT");
                }

                const row = previous.rows[0];

                if (
                    row.operation !== "UPDATE" ||
                    row.draft_id !== intent.draftId ||
                    row.customer_id !== intent.customerId ||
                    row.status !== "COMMITTED" ||
                    row.payload_sha256 !== intentDigest ||
                    String(row.draft_revision) !==
                        String(intent.revision)
                ) {
                    fail("CUSTOMER_UPDATE_REQUEST_CONFLICT");
                }

                await client.query("COMMIT");
                transaction = false;

                return {
                    success:true,
                    status:"COMMITTED",
                    customerId:row.customer_id,
                    replayed:true
                };
            }

            if (
                draft.active !== true ||
                String(draft.revision) !==
                    String(intent.revision)
            ) {
                fail("CUSTOMER_UPDATE_DRAFT_CONFLICT");
            }

            const existing = requireOne(
                await client.query(`
                    SELECT customer_id,
                           profile,
                           revision
                    FROM public.paisarule_customers
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND customer_id=$4
                    FOR UPDATE
                `,[...tenant,intent.customerId]),
                "CUSTOMER_UPDATE_TARGET_NOT_FOUND"
            );

            if (
                String(existing.revision) !==
                    String(intent.customerRevision)
            ) {
                fail("CUSTOMER_UPDATE_REVISION_CONFLICT");
            }

            const original = existing.profile;

            if (
                original?.identity?.customerId !==
                    intent.customerId ||
                original.identity.businessId !== scope.businessId ||
                original.identity.branchId !== scope.branchId ||
                original.identity.isDeleted !== false ||
                original.identity.isActive !== true ||
                original.internal?.isDeleted ||
                original.internal?.isArchived
            ) {
                fail("CUSTOMER_UPDATE_TARGET_UNAVAILABLE");
            }

            const media = await resolveVerifiedMedia(
                client,
                scope,
                intent.draftId,
                draft.draft_payload
            );

            const candidate = await buildValidatedProfile({
                client,
                scope,
                customerId:intent.customerId,
                draftId:intent.draftId,
                draft:draft.draft_payload,
                media
            });

            if (
                candidate?.identity?.customerId !==
                    intent.customerId ||
                candidate.identity.businessId !==
                    scope.businessId ||
                candidate.identity.branchId !==
                    scope.branchId
            ) {
                fail("CUSTOMER_UPDATE_PROFILE_SCOPE_INVALID");
            }

            // Preserve non-editable original domain values.
            const profile = {
                ...original,

                identity:{
                    ...original.identity,
                    updatedAt:candidate.identity.updatedAt
                },

                basic:{
                    ...original.basic,
                    fullName:candidate.basic.fullName,
                    displayName:candidate.basic.displayName,
                    mobileNumber:candidate.basic.mobileNumber,
                    fatherName:candidate.basic.fatherName,
                    spouseName:candidate.basic.spouseName,
                    whatsappNumber:candidate.basic.whatsappNumber,
                    email:candidate.basic.email,
                    preferredLanguage:
                        candidate.basic.preferredLanguage,
                    emergencyContactName:
                        candidate.basic.emergencyContactName,
                    emergencyContactNumber:
                        candidate.basic.emergencyContactNumber
                },

                personal:{
                    ...original.personal,
                    dateOfBirth:candidate.personal.dateOfBirth,
                    maritalStatus:candidate.personal.maritalStatus,
                    occupation:candidate.personal.occupation,
                    occupationOther:candidate.personal.occupationOther,
                    education:candidate.personal.education,
                    monthlyIncome:candidate.personal.monthlyIncome,
                    annualIncome:candidate.personal.annualIncome,
                    workPlace:candidate.personal.workPlace,
                    experience:candidate.personal.experience,
                    numberOfFamilyMembers:
                        candidate.personal.numberOfFamilyMembers
                },

                address:{
                    ...original.address,
                    currentAddress:{
                        ...original.address?.currentAddress,
                        ...candidate.address.currentAddress
                    },
                    permanentAddress:{
                        ...original.address?.permanentAddress,
                        ...candidate.address.permanentAddress
                    },
                    isPermanentAddressSame:
                        candidate.address.isPermanentAddressSame
                }
            };

            // Preserve existing photo unless a new verified
            // original object is explicitly supplied.
            if (media !== null) {
                profile.photo = candidate.photo;
                profile.originalPhoto = candidate.originalPhoto;
            }

            const sections =
                mergeCustomerEditSections(
                    original,
                    candidate
                );

            profile.kyc = sections.kyc;
            profile.nominee = sections.nominee;

            requireOne(
                await client.query(`
                    INSERT INTO
                        public.paisarule_customer_save_requests (
                            owner_id,business_id,branch_id,
                            request_id,draft_id,draft_revision,
                            payload_sha256,operation,status
                        )
                    VALUES (
                        $1,$2,$3,$4,$5,$6,$7,
                        'UPDATE','PENDING'
                    )
                    RETURNING request_id
                `,[
                    ...tenant,
                    intent.requestId,
                    intent.draftId,
                    intent.revision,
                    intentDigest
                ]),
                "CUSTOMER_UPDATE_REQUEST_INSERT_FAILED"
            );

            const saved = requireOne(
                await client.query(`
                    UPDATE public.paisarule_customers
                    SET profile=$5::jsonb,
                        revision=revision+1,
                        updated_at=clock_timestamp()
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND customer_id=$4
                      AND revision=$6
                    RETURNING customer_id,revision
                `,[
                    ...tenant,
                    intent.customerId,
                    JSON.stringify(profile),
                    intent.customerRevision
                ]),
                "CUSTOMER_UPDATE_FAILED"
            );

            requireOne(
                await client.query(`
                    UPDATE public.paisarule_customer_save_requests
                    SET status='COMMITTED',
                        customer_id=$5,
                        completed_at=clock_timestamp()
                    WHERE owner_id=$1
                      AND business_id=$2
                      AND branch_id=$3
                      AND request_id=$4
                      AND operation='UPDATE'
                      AND status='PENDING'
                    RETURNING request_id
                `,[
                    ...tenant,
                    intent.requestId,
                    intent.customerId
                ]),
                "CUSTOMER_UPDATE_COMMIT_FAILED"
            );

            await client.query("COMMIT");
            transaction = false;

            return {
                success:true,
                status:"COMMITTED",
                customerId:saved.customer_id,
                revision:Number(saved.revision),
                replayed:false
            };

        } catch(error) {

            if (transaction) {
                try {
                    await client.query("ROLLBACK");
                } catch {
                    discard=true;
                }
            }

            throw error;

        } finally {

            client.release(discard);
        }
    }

    return Object.freeze({updateCustomer});
}

module.exports = Object.freeze({
    validateUpdateIntent,
    createAtomicCustomerUpdateRepository
});
