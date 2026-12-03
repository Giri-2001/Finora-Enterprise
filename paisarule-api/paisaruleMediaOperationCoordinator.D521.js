"use strict";

const {createHash}=require("node:crypto");

const UUID=
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const SHA=/^[a-f0-9]{64}$/;

function uuid(value) {

    if(
        typeof value!=="string" ||
        !UUID.test(value)
    ) {

        throw Error("INVALID_MEDIA_LOCK_IDENTITY");
    }

    return value.toLowerCase();
}

function lockKey(scope,mediaId) {

    if(!scope || scope.role!=="OWNER") {

        throw Error("VERIFIED_MEDIA_OWNER_REQUIRED");
    }

    return [

        "PAISARULE_MEDIA_OPERATION_V1",

        uuid(scope.ownerId),

        uuid(scope.businessId),

        uuid(scope.branchId),

        uuid(mediaId)

    ].join(":");
}

function createMediaOperationLock({

    lockPool,

    assertDatabaseIdentity,

    authenticateScope

}) {

    if(

        !lockPool ||

        typeof lockPool.connect!=="function" ||

        typeof assertDatabaseIdentity!=="function" ||

        typeof authenticateScope!=="function"

    ) {

        throw Error("MEDIA_LOCK_BINDINGS_REQUIRED");
    }

    async function run(authority,mediaId,operation) {

        if(typeof operation!=="function") {

            throw Error("MEDIA_OPERATION_REQUIRED");
        }

        const id=uuid(mediaId);

        const scope=await authenticateScope(authority);

        const key=lockKey(scope,id);

        // Dedicated connection pool for operation locks.
        // Journal transactions use their own pool.

        const client=await lockPool.connect();

        const controller=new AbortController();

        let acquired=false;

        let discard=false;

        let active=false;

        const onConnectionError=()=>{

            active=false;

            discard=true;

            controller.abort(
                Error("MEDIA_LOCK_CONNECTION_LOST")
            );
        };

        client.on("error",onConnectionError);

        try {

            await assertDatabaseIdentity(client);

            const result=await client.query(`

                SELECT pg_try_advisory_lock(

                    hashtextextended($1::text,0)

                ) AS acquired

            `,[key]);

            if(result.rows[0]?.acquired!==true) {

                throw Error("MEDIA_OPERATION_BUSY");
            }

            acquired=true;

            active=true;

            async function assertActive() {

                if(!active || controller.signal.aborted) {

                    throw Error("MEDIA_OPERATION_LOCK_LOST");
                }

                const current=await authenticateScope(
                    authority
                );

                if(lockKey(current,id)!==key) {

                    throw Error("MEDIA_OPERATION_SCOPE_CHANGED");
                }

                await client.query("SELECT 1");

                if(!active || controller.signal.aborted) {

                    throw Error("MEDIA_OPERATION_LOCK_LOST");
                }

                return true;
            }

            await assertActive();

            const output=await operation({

                scope,

                mediaId:id,

                assertActive,

                signal:controller.signal

            });

            await assertActive();

            return output;

        } catch(error) {

            if(
                error.message!=="MEDIA_OPERATION_BUSY"
            ) {

                discard=true;
            }

            throw error;

        } finally {

            active=false;

            if(acquired && !controller.signal.aborted) {

                try {

                    const result=await client.query(`

                        SELECT pg_advisory_unlock(

                            hashtextextended($1::text,0)

                        ) AS released

                    `,[key]);

                    if(result.rows[0]?.released!==true) {

                        discard=true;
                    }

                } catch {

                    discard=true;
                }
            }

            client.removeListener(
                "error",
                onConnectionError
            );

            client.release(discard);
        }
    }

    return Object.freeze({run});
}

function inspectDurablePart({

    upload,

    parts,

    partNumber,

    binary,

    expectedSha256

}) {

    if(

        !upload ||

        upload.status!=="UPLOADING" ||

        !upload.native_upload_id ||

        !Array.isArray(parts) ||

        !(binary instanceof Uint8Array) ||

        !Number.isSafeInteger(partNumber) ||

        typeof expectedSha256!=="string" ||

        !SHA.test(expectedSha256)

    ) {

        throw Error("INVALID_MEDIA_PART_CONTEXT");
    }

    const count=Number(upload.part_count);

    const size=Number(upload.part_bytes);

    const total=Number(upload.original_bytes);

    if(

        !Number.isSafeInteger(count) ||

        count<1 ||

        count>10000 ||

        !Number.isSafeInteger(size) ||

        size<5242880 ||

        size>5368709120 ||

        !Number.isSafeInteger(total) ||

        total<1 ||

        total>5*1024**4 ||

        Math.ceil(total/size)!==count ||

        partNumber<1 ||

        partNumber>count

    ) {

        throw Error("INVALID_MEDIA_PART_PLAN");
    }

    const wanted=Math.min(

        size,

        total-(partNumber-1)*size

    );

    if(binary.byteLength!==wanted) {

        throw Error("MEDIA_PART_BYTES_MISMATCH");
    }

    const actualSha256=createHash("sha256")

        .update(binary)

        .digest("hex");

    if(actualSha256!==expectedSha256) {

        throw Error("MEDIA_PART_SHA256_MISMATCH");
    }

    const matching=parts.filter(

        part=>Number(part.part_number)===partNumber

    );

    if(matching.length>1) {

        throw Error("DUPLICATE_MEDIA_JOURNAL_PART");
    }

    if(matching.length===0) {

        return Object.freeze({

            action:"UPLOAD_REQUIRED",

            partNumber,

            bytes:wanted,

            sha256:actualSha256

        });
    }

    const existing=matching[0];

    if(

        Number(existing.part_bytes)!==wanted ||

        existing.part_sha256!==actualSha256 ||

        typeof existing.r2_etag!=="string" ||

        !existing.r2_etag

    ) {

        throw Error("CONFIRMED_MEDIA_PART_CONFLICT");
    }

    return Object.freeze({

        action:"REUSE_CONFIRMED_PART",

        partNumber,

        bytes:wanted,

        sha256:actualSha256,

        etag:existing.r2_etag,

        replayed:true

    });
}

module.exports=Object.freeze({

    lockKey,

    createMediaOperationLock,

    inspectDurablePart

});