"use strict";

const {
    timingSafeEqual
}=require("node:crypto");

const SHA=/^[a-f0-9]{64}$/;

const UUID=
 /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;

const OPS=new Set(["start","part","finish"]);

function sameHash(a,b) {

    return SHA.test(a || "") &&

        SHA.test(b || "") &&

        timingSafeEqual(

            Buffer.from(a,"hex"),

            Buffer.from(b,"hex")
        );
}

function validProof(proof) {

    return !!proof &&

        OPS.has(proof.operation) &&

        UUID.test(proof.nonce || "") &&

        SHA.test(proof.hash || "") &&

        SHA.test(proof.signature || "") &&

        Number.isSafeInteger(proof.timestamp);
}

function createActiveStorageAuthority({

    now=Date.now,

    maxActive=256

}={}) {

    if(

        !Number.isInteger(maxActive) ||

        maxActive<1 ||

        maxActive>4096

    ) {

        throw Error("INVALID_ACTIVE_OPERATION_LIMIT");
    }

    const active=new Map();

    async function run({

        proof,

        assertActive,

        send,

        signal

    }) {

        if(

            !validProof(proof) ||

            typeof assertActive!=="function" ||

            typeof send!=="function" ||

            Math.abs(now()-proof.timestamp)>30000

        ) {

            throw Error("INVALID_STORAGE_AUTHORITY");
        }

        if(

            active.size>=maxActive ||

            active.has(proof.nonce)

        ) {

            throw Error("STORAGE_AUTHORITY_BUSY");
        }

        signal?.throwIfAborted();

        await assertActive();

        signal?.throwIfAborted();

        // Recheck after asynchronous authorization.

        if(

            active.size>=maxActive ||

            active.has(proof.nonce) ||

            Math.abs(now()-proof.timestamp)>30000

        ) {

            throw Error("STORAGE_AUTHORITY_CHANGED");
        }

        const identity=Object.freeze({

            operation:proof.operation,

            timestamp:proof.timestamp,

            nonce:proof.nonce,

            hash:proof.hash,

            signature:proof.signature

        });

        const entry=Object.freeze({

            proof:identity,

            assertActive,

            signal,

            expiresAt:now()+180000

        });

        active.set(identity.nonce,entry);

        try {

            const result=await send();

            signal?.throwIfAborted();

            await assertActive();

            if(

                active.get(identity.nonce)!==entry ||

                now()>=entry.expiresAt

            ) {

                throw Error("STORAGE_AUTHORITY_EXPIRED");
            }

            return result;

        } finally {

            if(active.get(identity.nonce)===entry) {

                active.delete(identity.nonce);
            }
        }
    }

    async function authorize(proof) {

        if(!validProof(proof)) return false;

        const entry=active.get(proof.nonce);

        if(

            !entry ||

            entry.signal?.aborted ||

            now()>=entry.expiresAt ||

            entry.proof.operation!==proof.operation ||

            entry.proof.timestamp!==proof.timestamp ||

            !sameHash(entry.proof.hash,proof.hash) ||

            !sameHash(

                entry.proof.signature,

                proof.signature

            )

        ) {

            return false;
        }

        try {

            await entry.assertActive();

            return active.get(proof.nonce)===entry &&

                !entry.signal?.aborted &&

                now()<entry.expiresAt;

        } catch {

            return false;
        }
    }

    return Object.freeze({

        run,

        authorize,

        activeCount:()=>active.size

    });
}

module.exports=Object.freeze({

    createActiveStorageAuthority

});