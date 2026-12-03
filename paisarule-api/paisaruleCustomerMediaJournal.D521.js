"use strict";

const UUID =
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const SHA256 =
    /^[a-f0-9]{64}$/;

const MIN_PART = 5 * 1024 * 1024;

const MAX_PART = 5 * 1024 * 1024 * 1024;

const MAX_OBJECT = 5 * 1024 ** 4;

function uuid(value) {

    if (

        typeof value !== "string" ||

        !UUID.test(value)

    ) {

        throw Error("INVALID_MEDIA_UUID");
    }

    return value.toLowerCase();
}

function hash(value) {

    if (

        typeof value !== "string" ||

        !SHA256.test(value)

    ) {

        throw Error("INVALID_MEDIA_SHA256");
    }

    return value;
}

function integer(value,min,max) {

    if (

        !Number.isSafeInteger(value) ||

        value < min ||

        value > max

    ) {

        throw Error("INVALID_MEDIA_INTEGER");
    }

    return value;
}

function scoped(scope) {

    if (!scope || scope.role !== "OWNER") {

        throw Error("VERIFIED_OWNER_REQUIRED");
    }

    return [

        uuid(scope.ownerId),

        uuid(scope.businessId),

        uuid(scope.branchId)

    ];
}

function objectKey(scope,mediaId) {

    return "customers/" +

        scoped(scope).join("/") +

        "/" + uuid(mediaId) +

        "/original";
}

function validatePlan(input) {

    if (!input || typeof input !== "object") {

        throw Error("INVALID_MEDIA_PLAN");
    }

    const originalBytes = integer(

        input.originalBytes,

        1,

        MAX_OBJECT

    );

    const partBytes = integer(

        input.partBytes,

        MIN_PART,

        MAX_PART

    );

    const partCount = Math.ceil(

        originalBytes / partBytes

    );

    integer(partCount,1,10000);

    return Object.freeze({

        mediaId:uuid(input.mediaId),

        draftId:uuid(input.draftId),

        originalBytes,

        originalSha256:hash(input.originalSha256),

        partBytes,

        partCount

    });
}

function expectedPartBytes(
    originalBytes,
    partBytes,
    partNumber
) {

    const total = integer(

        originalBytes,1,MAX_OBJECT

    );

    const size = integer(

        partBytes,MIN_PART,MAX_PART

    );

    const count = Math.ceil(total/size);

    integer(count,1,10000);

    integer(partNumber,1,count);

    return Math.min(

        size,

        total - (partNumber-1)*size

    );
}

function validReceipt(receipt) {

    if (!receipt || typeof receipt !== "object") {

        throw Error("STORAGE_PART_RECEIPT_REQUIRED");
    }

    if (

        typeof receipt.etag !== "string" ||

        receipt.etag.length === 0 ||

        receipt.etag.length > 512 ||

        /[\r\n\0]/.test(receipt.etag)

    ) {

        throw Error("INVALID_STORAGE_ETAG");
    }

    return {

        partNumber:integer(

            receipt.partNumber,1,10000

        ),

        partBytes:integer(

            receipt.bytes,1,MAX_PART

        ),

        partSha256:hash(receipt.sha256),

        etag:receipt.etag

    };
}

const WHERE_SCOPE = `

    owner_id=$1::uuid

    AND business_id=$2::uuid

    AND branch_id=$3::uuid

    AND media_id=$4::uuid

`;

function createCustomerMediaJournal({

    pool,

    assertDatabaseIdentity,

    authorizeTransaction,

    verifyStoragePartReceipt,

    verifyNativeUploadReceipt,

    verifyOriginalContentReceipt

}) {

    if (

        !pool ||

        typeof pool.connect !== "function" ||

        typeof assertDatabaseIdentity !== "function" ||

        typeof authorizeTransaction !== "function" ||

        typeof verifyStoragePartReceipt !== "function"

    ) {

        throw Error("VERIFIED_MEDIA_BINDINGS_REQUIRED");
    }

    async function transaction(authority,operation) {

        const client=await pool.connect();

        let begun=false;

        let discard=false;

        try {

            await client.query("BEGIN");

            begun=true;

            await assertDatabaseIdentity(client);

            await client.query(

                "SET LOCAL search_path TO pg_catalog, public"

            );

            await client.query(

                "SET LOCAL lock_timeout TO '3s'"

            );

            await client.query(

                "SET LOCAL statement_timeout TO '8s'"

            );

            const roleResult=await client.query(`

                SELECT current_user AS role,

                    r.rolsuper,

                    r.rolbypassrls,

                    pg_has_role(

                        current_user,

                        'paisarule_api_runtime',

                        'USAGE'

                    ) AS runtime_inherited

                FROM pg_roles r

                WHERE r.rolname=current_user

            `);

            const role=roleResult.rows[0];

            if (

                roleResult.rowCount!==1 ||

                role.role!=="paisarule_api_login" ||

                role.rolsuper!==false ||

                role.rolbypassrls!==false ||

                role.runtime_inherited!==true

            ) {

                throw Error("UNSAFE_MEDIA_RUNTIME");
            }

            const scope=await authorizeTransaction(

                client,

                authority

            );

            const parameters=scoped(scope);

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

            `,parameters);

            const result=await operation(

                client,

                scope,

                parameters

            );

            await client.query("COMMIT");

            begun=false;

            return result;

        } catch(error) {

            discard=true;

            if (begun) {

                try {

                    await client.query("ROLLBACK");

                } catch {

                    // Connection is discarded below.
                }
            }

            throw error;

        } finally {

            client.release(discard);
        }
    }

    async function lockUpload(client,params) {

        const result=await client.query(`

            SELECT *

            FROM public.paisarule_customer_media_uploads

            WHERE ${WHERE_SCOPE}

            FOR UPDATE

        `,params);

        if (result.rowCount!==1) {

            throw Error("MEDIA_UPLOAD_NOT_FOUND");
        }

        return result.rows[0];
    }

    async function readParts(client,params) {

        const result=await client.query(`

            SELECT

                part_number,

                part_bytes,

                part_sha256,

                r2_etag

            FROM public.paisarule_customer_media_parts

            WHERE ${WHERE_SCOPE}

            ORDER BY part_number

        `,params);

        return result.rows;
    }

    async function createUpload(authority,input) {

        const plan=validatePlan(input);

        return transaction(

            authority,

            async(client,scope,scopeParams)=>{

                const draft=await client.query(`

                    SELECT draft_id

                    FROM public.paisarule_customer_drafts

                    WHERE owner_id=$1::uuid

                      AND business_id=$2::uuid

                      AND branch_id=$3::uuid

                      AND draft_id=$4::uuid

                      AND expires_at>clock_timestamp()

                    FOR UPDATE

                `,[...scopeParams,plan.draftId]);

                if (draft.rowCount!==1) {

                    throw Error("ACTIVE_MEDIA_DRAFT_REQUIRED");
                }

                const committed=await client.query(`

                    SELECT 1

                    FROM public.paisarule_customer_save_requests

                    WHERE owner_id=$1::uuid

                      AND business_id=$2::uuid

                      AND branch_id=$3::uuid

                      AND draft_id=$4::uuid

                      AND operation IN ('CREATE','UPDATE')

                      AND status='COMMITTED'

                    LIMIT 1

                `,[...scopeParams,plan.draftId]);

                if (committed.rowCount!==0) {

                    throw Error("CUSTOMER_DRAFT_ALREADY_COMMITTED");
                }

                const params=[

                    ...scopeParams,

                    plan.mediaId

                ];

                const key=objectKey(

                    scope,plan.mediaId

                );

                await client.query(`

                    INSERT INTO

                    public.paisarule_customer_media_uploads

                    (

                        owner_id,

                        business_id,

                        branch_id,

                        media_id,

                        draft_id,

                        original_bytes,

                        original_sha256,

                        part_bytes,

                        part_count,

                        object_key,

                        status

                    )

                    VALUES (

                        $1::uuid,

                        $2::uuid,

                        $3::uuid,

                        $4::uuid,

                        $5::uuid,

                        $6::bigint,

                        $7,

                        $8::bigint,

                        $9::integer,

                        $10,

                        'CREATED'

                    )

                    ON CONFLICT DO NOTHING

                `,[

                    ...params,

                    plan.draftId,

                    plan.originalBytes,

                    plan.originalSha256,

                    plan.partBytes,

                    plan.partCount,

                    key

                ]);

                const row=await lockUpload(

                    client,params

                );

                if (

                    row.draft_id!==plan.draftId ||

                    Number(row.original_bytes)!==plan.originalBytes ||

                    row.original_sha256!==plan.originalSha256 ||

                    Number(row.part_bytes)!==plan.partBytes ||

                    Number(row.part_count)!==plan.partCount ||

                    row.object_key!==key ||

                    row.status==="ABORTED"

                ) {

                    throw Error("MEDIA_UPLOAD_IDENTITY_CONFLICT");
                }

                return row;
            }
        );
    }

    async function readUpload(authority,mediaId) {

        const id=uuid(mediaId);

        return transaction(

            authority,

            async(client,scope,scopeParams)=>{

                const params=[

                    ...scopeParams,id

                ];

                const upload=await lockUpload(

                    client,params

                );

                const parts=await readParts(

                    client,params

                );

                return {

                    upload,

                    parts

                };
            }
        );
    }

    async function confirmPart(

        authority,

        mediaId,

        storageReceipt

    ) {

        const id=uuid(mediaId);

        const receipt=validReceipt(storageReceipt);

        return transaction(

            authority,

            async(client,scope,scopeParams)=>{

                const params=[

                    ...scopeParams,id

                ];

                const upload=await lockUpload(

                    client,params

                );

                if (

                    upload.status!=="UPLOADING" ||

                    !upload.native_upload_id

                ) {

                    throw Error("MEDIA_UPLOAD_NOT_ACTIVE");
                }

                const expected=expectedPartBytes(

                    Number(upload.original_bytes),

                    Number(upload.part_bytes),

                    receipt.partNumber

                );

                if (receipt.partBytes!==expected) {

                    throw Error("MEDIA_PART_SIZE_MISMATCH");
                }

                // Mandatory trusted server-side verification.
                // A browser-provided ETag or hash is not proof.

                const verified=await verifyStoragePartReceipt({

                    scope,

                    upload,

                    receipt:storageReceipt

                });

                if (verified!==true) {

                    throw Error("UNVERIFIED_STORAGE_PART");
                }

                await client.query(`

                    INSERT INTO

                    public.paisarule_customer_media_parts

                    (

                        owner_id,

                        business_id,

                        branch_id,

                        media_id,

                        part_number,

                        part_bytes,

                        part_sha256,

                        r2_etag

                    )

                    VALUES (

                        $1::uuid,

                        $2::uuid,

                        $3::uuid,

                        $4::uuid,

                        $5::integer,

                        $6::bigint,

                        $7,

                        $8

                    )

                    ON CONFLICT DO NOTHING

                `,[

                    ...params,

                    receipt.partNumber,

                    receipt.partBytes,

                    receipt.partSha256,

                    receipt.etag

                ]);

                const existing=await client.query(`

                    SELECT

                        part_bytes,

                        part_sha256,

                        r2_etag

                    FROM public.paisarule_customer_media_parts

                    WHERE ${WHERE_SCOPE}

                      AND part_number=$5::integer

                `,[...params,receipt.partNumber]);

                const row=existing.rows[0];

                if (

                    existing.rowCount!==1 ||

                    Number(row.part_bytes)!==receipt.partBytes ||

                    row.part_sha256!==receipt.partSha256 ||

                    row.r2_etag!==receipt.etag

                ) {

                    throw Error("MEDIA_PART_RECEIPT_CONFLICT");
                }

                return {

                    confirmed:true,

                    partNumber:receipt.partNumber

                };
            }
        );
    }

    async function beginCompletion(authority,mediaId) {

        const id=uuid(mediaId);

        return transaction(

            authority,

            async(client,scope,scopeParams)=>{

                const params=[...scopeParams,id];

                const upload=await lockUpload(

                    client,params

                );

                if (

                    !["UPLOADING","COMPLETING"]

                        .includes(upload.status)

                ) {

                    throw Error("MEDIA_COMPLETION_NOT_ALLOWED");
                }

                const parts=await readParts(

                    client,params

                );

                if (

                    parts.length!==Number(upload.part_count)

                ) {

                    throw Error("MEDIA_PARTS_INCOMPLETE");
                }

                let total=0;

                for (let i=0;i<parts.length;i++) {

                    const part=parts[i];

                    if (

                        Number(part.part_number)!==i+1 ||

                        Number(part.part_bytes)!==

                            expectedPartBytes(

                                Number(upload.original_bytes),

                                Number(upload.part_bytes),

                                i+1

                            )

                    ) {

                        throw Error("MEDIA_PART_SEQUENCE_INVALID");
                    }

                    total+=Number(part.part_bytes);
                }

                if (

                    total!==Number(upload.original_bytes)

                ) {

                    throw Error("MEDIA_TOTAL_BYTES_MISMATCH");
                }

                if (upload.status==="UPLOADING") {

                    const result=await client.query(`

                        UPDATE public.paisarule_customer_media_uploads

                        SET status='COMPLETING',

                            updated_at=clock_timestamp()

                        WHERE ${WHERE_SCOPE}

                          AND status='UPLOADING'

                    `,params);

                    if (result.rowCount!==1) {

                        throw Error("MEDIA_COMPLETION_CONFLICT");
                    }
                }

                return {

                    mediaId:id,

                    status:"COMPLETING",

                    nativeUploadId:upload.native_upload_id,

                    objectKey:upload.object_key,

                    originalBytes:Number(

                        upload.original_bytes

                    ),

                    originalSha256:upload.original_sha256,

                    parts:parts.map(part=>({

                        partNumber:Number(part.part_number),

                        etag:part.r2_etag

                    })),

                    readyForCustomerCommit:false

                };
            }
        );
    }

    async function bindNativeUpload(
        authority,
        mediaId,
        receipt
    ) {

        const id=uuid(mediaId);

        if (
            typeof verifyNativeUploadReceipt!=="function"
        ) {

            throw Error("TRUSTED_NATIVE_VERIFIER_REQUIRED");
        }

        if (

            !receipt ||

            typeof receipt.uploadId!=="string" ||

            receipt.uploadId.length===0 ||

            receipt.uploadId.length>4096 ||

            /[\r\n\0]/.test(receipt.uploadId)

        ) {

            throw Error("INVALID_NATIVE_UPLOAD_RECEIPT");
        }

        const nativeUploadId=receipt.uploadId;

        return transaction(

            authority,

            async(client,scope,scopeParams)=>{

                const params=[...scopeParams,id];

                const upload=await lockUpload(
                    client,params
                );

                if (

                    upload.native_upload_id &&

                    upload.native_upload_id!==nativeUploadId

                ) {

                    throw Error("NATIVE_UPLOAD_ID_CONFLICT");
                }

                if (

                    !["CREATED","UPLOADING"]
                        .includes(upload.status)

                ) {

                    throw Error("NATIVE_UPLOAD_STATE_INVALID");
                }

                const trusted=await verifyNativeUploadReceipt({

                    scope,

                    upload,

                    receipt

                });

                if (trusted!==true) {

                    throw Error("UNTRUSTED_NATIVE_UPLOAD_RECEIPT");
                }

                if (

                    upload.status==="UPLOADING" &&

                    upload.native_upload_id===nativeUploadId

                ) {

                    return {

                        mediaId:id,

                        status:"UPLOADING",

                        replayed:true

                    };
                }

                if (

                    upload.status!=="CREATED" ||

                    upload.native_upload_id!==null

                ) {

                    throw Error("NATIVE_UPLOAD_STATE_CONFLICT");
                }

                const updated=await client.query(`

                    UPDATE public.paisarule_customer_media_uploads

                    SET native_upload_id=$5,

                        status='UPLOADING',

                        updated_at=clock_timestamp()

                    WHERE ${WHERE_SCOPE}

                      AND status='CREATED'

                      AND native_upload_id IS NULL

                `,[...params,nativeUploadId]);

                if (updated.rowCount!==1) {

                    throw Error("NATIVE_UPLOAD_BIND_CONFLICT");
                }

                return {

                    mediaId:id,

                    status:"UPLOADING",

                    replayed:false

                };
            }
        );
    }

    async function confirmVerifiedOriginal(
        authority,
        mediaId,
        receipt
    ) {

        const id=uuid(mediaId);

        if (

            typeof verifyOriginalContentReceipt!=="function"

        ) {

            throw Error("TRUSTED_CONTENT_VERIFIER_REQUIRED");
        }

        if (!receipt || typeof receipt!=="object") {

            throw Error("CONTENT_RECEIPT_REQUIRED");
        }

        const bytes=integer(

            receipt.storedBytes,

            1,

            MAX_OBJECT

        );

        const checksum=hash(receipt.storedSha256);

        return transaction(

            authority,

            async(client,scope,scopeParams)=>{

                const params=[...scopeParams,id];

                const upload=await lockUpload(

                    client,params

                );

                if (

                    !["COMPLETING","VERIFIED"]
                        .includes(upload.status)

                ) {

                    throw Error("ORIGINAL_NOT_READY_FOR_VERIFICATION");
                }

                if (

                    receipt.objectKey!==upload.object_key ||

                    bytes!==Number(upload.original_bytes) ||

                    checksum!==upload.original_sha256

                ) {

                    throw Error("ORIGINAL_CONTENT_MISMATCH");
                }

                // This dependency must verify a trusted,
                // server-generated receipt. Browser assertions
                // are never sufficient.

                const trusted=await verifyOriginalContentReceipt({

                    scope,

                    upload,

                    receipt

                });

                if (trusted!==true) {

                    throw Error("UNTRUSTED_ORIGINAL_CONTENT");
                }

                if (upload.status==="VERIFIED") {

                    if (

                        Number(upload.stored_bytes)!==bytes ||

                        upload.stored_sha256!==checksum ||

                        !upload.verified_at

                    ) {

                        throw Error("VERIFIED_MEDIA_STATE_CONFLICT");
                    }

                    return {

                        mediaId:id,

                        status:"VERIFIED",

                        readyForCustomerCommit:true,

                        replayed:true

                    };
                }

                const updated=await client.query(`

                    UPDATE public.paisarule_customer_media_uploads

                    SET stored_bytes=$5::bigint,

                        stored_sha256=$6,

                        verified_at=clock_timestamp(),

                        updated_at=clock_timestamp(),

                        status='VERIFIED'

                    WHERE ${WHERE_SCOPE}

                      AND status='COMPLETING'

                `,[...params,bytes,checksum]);

                if (updated.rowCount!==1) {

                    throw Error("MEDIA_VERIFICATION_CONFLICT");
                }

                return {

                    mediaId:id,

                    status:"VERIFIED",

                    readyForCustomerCommit:true,

                    replayed:false

                };
            }
        );
    }

    return Object.freeze({

        createUpload,

        readUpload,

        confirmPart,

        beginCompletion,

        bindNativeUpload,

        confirmVerifiedOriginal

    });
}

module.exports=Object.freeze({

    validatePlan,

    expectedPartBytes,

    objectKey,

    validReceipt,

    createCustomerMediaJournal

});