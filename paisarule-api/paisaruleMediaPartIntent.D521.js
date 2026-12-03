"use strict";

const {
    expectedPartBytes
}=require("./paisaruleCustomerMediaJournal.D521.js");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const SHA=/^[a-f0-9]{64}$/;

function validateIntent(upload,input) {

    if(

        !upload ||

        upload.status!=="UPLOADING" ||

        typeof upload.media_id!=="string" ||

        !UUID.test(upload.media_id) ||

        typeof upload.native_upload_id!=="string" ||

        upload.native_upload_id.length<1 ||

        upload.native_upload_id.length>4096 ||

        !input ||

        !Number.isSafeInteger(input.partNumber) ||

        !Number.isSafeInteger(input.bytes) ||

        typeof input.sha256!=="string" ||

        !SHA.test(input.sha256)

    ) {

        throw Error("INVALID_DURABLE_PART_INTENT");
    }

    const wanted=expectedPartBytes(

        Number(upload.original_bytes),

        Number(upload.part_bytes),

        input.partNumber

    );

    if(input.bytes!==wanted) {

        throw Error("PART_INTENT_BYTES_MISMATCH");
    }

    return Object.freeze({

        mediaId:upload.media_id,

        nativeUploadId:upload.native_upload_id,

        partNumber:input.partNumber,

        bytes:input.bytes,

        sha256:input.sha256

    });
}

function assertMatchingIntent(existing,intent) {

    if(

        !existing ||

        existing.media_id!==intent.mediaId ||

        existing.native_upload_id!==intent.nativeUploadId ||

        Number(existing.part_number)!==intent.partNumber ||

        Number(existing.part_bytes)!==intent.bytes ||

        existing.part_sha256!==intent.sha256

    ) {

        throw Error("DURABLE_PART_INTENT_CONFLICT");
    }

    return true;
}

// Internal repository operation.
// Must receive an already authenticated transaction,
// with tenant RLS and parent upload row lock established.

async function reservePartIntent({

    client,

    scope,

    upload,

    input

}) {

    if(

        !client ||

        typeof client.query!=="function" ||

        !scope ||

        scope.role!=="OWNER" ||

        !UUID.test(scope.ownerId || "") ||

        !UUID.test(scope.businessId || "") ||

        !UUID.test(scope.branchId || "") ||

        upload?.owner_id!==scope.ownerId ||

        upload?.business_id!==scope.businessId ||

        upload?.branch_id!==scope.branchId

    ) {

        throw Error("VERIFIED_PART_INTENT_SCOPE_REQUIRED");
    }

    const intent=validateIntent(upload,input);

    const params=[

        scope.ownerId,

        scope.businessId,

        scope.branchId,

        intent.mediaId,

        intent.partNumber

    ];

    // Recheck the authoritative upload state and
    // retain its row lock until the intent commits.

    const locked=await client.query(`

        SELECT *

        FROM public.paisarule_customer_media_uploads

        WHERE owner_id=$1::uuid

          AND business_id=$2::uuid

          AND branch_id=$3::uuid

          AND media_id=$4::uuid

        FOR UPDATE

    `,params.slice(0,4));

    if(locked.rowCount!==1) {

        throw Error("ACTIVE_MEDIA_UPLOAD_NOT_FOUND");
    }

    const current=validateIntent(

        locked.rows[0],input

    );

    if(

        current.mediaId!==intent.mediaId ||

        current.nativeUploadId!==intent.nativeUploadId ||

        current.bytes!==intent.bytes ||

        current.sha256!==intent.sha256

    ) {

        throw Error("MEDIA_UPLOAD_IDENTITY_CHANGED");
    }

    const inserted=await client.query(`

        INSERT INTO

        public.paisarule_customer_media_part_intents

        (

            owner_id,

            business_id,

            branch_id,

            media_id,

            part_number,

            part_bytes,

            part_sha256,

            native_upload_id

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

        RETURNING part_number

    `,[

        ...params,

        intent.bytes,

        intent.sha256,

        intent.nativeUploadId

    ]);

    const existing=await client.query(`

        SELECT

            media_id,

            native_upload_id,

            part_number,

            part_bytes,

            part_sha256

        FROM

            public.paisarule_customer_media_part_intents

        WHERE owner_id=$1::uuid

          AND business_id=$2::uuid

          AND branch_id=$3::uuid

          AND media_id=$4::uuid

          AND part_number=$5::integer

    `,params);

    if(existing.rowCount!==1) {

        throw Error("DURABLE_PART_INTENT_NOT_FOUND");
    }

    assertMatchingIntent(

        existing.rows[0],intent

    );

    return Object.freeze({

        ...intent,

        replayed:inserted.rowCount===0

    });
}

module.exports=Object.freeze({

    validateIntent,

    assertMatchingIntent,

    reservePartIntent

});