// PAISARULE D521 - DURABLE DOCUMENT STORAGE NONCE
// Internal Durable Object only.
// Admission is called only after verified HMAC.
// No public route or production binding activation.

const NONCE=/^[a-f0-9]{32}$/;
const RETENTION_MS=180000;
const CLEANUP_INTERVAL_MS=60000;
const BATCH=256;

function validNonce(nonce){
    return typeof nonce==="string"&&NONCE.test(nonce);
}

function validExpiry(expiresAt,now){
    return Number.isSafeInteger(expiresAt)&&
        expiresAt>now&&expiresAt<=now+180000;
}

export class LoanDocumentStorageNonceD521 {

    constructor(ctx,env){
        if(typeof ctx?.storage?.transaction!=="function"||
            typeof ctx.storage.setAlarm!=="function"||
            typeof ctx.storage.getAlarm!=="function"||
            typeof ctx.storage.sync!=="function"){
            throw Error("DURABLE_NONCE_STORAGE_REQUIRED");
        }
        this.storage=ctx.storage;
    }

    async fetch(request){
        try{
            if(request.method!=="POST"||
                new URL(request.url).pathname!=="/admit"){
                return new Response(null,{status:404});
            }

            const nonce=request.headers.get("x-pr-nonce");
            const expiry=request.headers.get("x-pr-expiry");
            const now=Date.now();

            if(!validNonce(nonce)||
                !expiry||!/^[0-9]{13}$/.test(expiry)||
                !validExpiry(Number(expiry),now)||
                request.body!==null){
                return new Response(null,{status:400});
            }

            // Schedule cleanup before consuming nonce.
            const alarm=await this.storage.getAlarm();
            if(alarm===null||alarm>now+CLEANUP_INTERVAL_MS){
                await this.storage.setAlarm(now+CLEANUP_INTERVAL_MS);
            }

            const admitted=await this.storage.transaction(async txn=>{
                const key="nonce:"+nonce;
                const existing=await txn.get(key);
                // Never re-admit until cleanup removes the record.
                if(existing!==undefined)return false;
                await txn.put(key,Date.now()+RETENTION_MS);
                return true;
            });

            if(admitted!==true)return new Response(null,{status:409});

            const nextAlarm=await this.storage.getAlarm();
            if(nextAlarm===null||nextAlarm>Date.now()+CLEANUP_INTERVAL_MS){
                await this.storage.setAlarm(Date.now()+CLEANUP_INTERVAL_MS);
            }

            await this.storage.sync();

            return new Response(null,{status:204});

        }catch{
            return new Response(null,{status:503});
        }
    }

    async alarm(){

        // Keep cleanup scheduled even if this batch fails.
        // Cleanup only schedules another alarm when records remain.

        let cursor;
        let retained=0;
        const now=Date.now();

        while(true){
            const options={prefix:"nonce:",limit:BATCH};
            if(cursor!==undefined)options.startAfter=cursor;
            const entries=await this.storage.list(options);
            if(entries.size===0)break;

            for(const [key,expiry] of entries){
                cursor=key;
                if(Number.isSafeInteger(expiry)&&expiry<=now){
                    await this.storage.transaction(async txn=>{
                        const current=await txn.get(key);
                        if(current===expiry&&current<=now){
                            await txn.delete(key);
                        }
                    });
                }else{
                    retained++;
                }
            }

            if(entries.size<BATCH)break;
        }

        // Inspect storage again after cleanup.
        // A concurrent admission also independently schedules its alarm.
        const remaining=await this.storage.list({prefix:"nonce:",limit:1});
        if(remaining.size>0){
            const pending=await this.storage.getAlarm();
            if(pending===null||pending>Date.now()+CLEANUP_INTERVAL_MS){
                await this.storage.setAlarm(Date.now()+CLEANUP_INTERVAL_MS);
            }
        }
        // When empty, leave the consumed alarm unscheduled.
        // Never cancel an alarm installed by a concurrent admission.
        await this.storage.sync();
        return retained;
    }
}

export function createLoanDocumentNonceAdmission({
    namespace,isReleased
}={}){

    if(typeof namespace?.idFromName!=="function"||
        typeof namespace?.get!=="function"||
        typeof isReleased!=="function"){
        throw Error("NONCE_NAMESPACE_REQUIRED");
    }

    return async function admitNonce({nonce,expiresAt}={}){
        if(!validNonce(nonce)||!validExpiry(expiresAt,Date.now()))return false;
        try{
            if(await isReleased()!==true)return false;

            // Same nonce always reaches the same durable shard.
            const id=namespace.idFromName("loan-document-v1:"+nonce.slice(0,2));
            const stub=namespace.get(id);

            const response=await stub.fetch(
                "https://nonce.internal/admit",
                {method:"POST",headers:{
                    "x-pr-nonce":nonce,
                    "x-pr-expiry":String(expiresAt)
                }}
            );

            if(response.status!==204)return false;
            return await isReleased()===true;

        }catch{
            return false;
        }
    };
}