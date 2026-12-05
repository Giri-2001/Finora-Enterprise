// PAISARULE D521 - PRIVATE DOCUMENT WORKER RUNTIME
// Internal composition only. No public route registration.
// Missing configuration must fail closed.

import {createLoanDocumentR2Storage} from "./paisaruleLoanDocumentR2Storage.D521.mjs";
import {createLoanDocumentStorageHandler} from "./paisaruleLoanDocumentStorageHandler.D521.mjs";
import {createLoanDocumentNonceAdmission} from "./paisaruleLoanDocumentStorageNonce.D521.mjs";

export {LoanDocumentStorageNonceD521} from "./paisaruleLoanDocumentStorageNonce.D521.mjs";

const ROUTE="/internal/loan-document-storage/v1";
const HASH=/^[a-f0-9]{64}$/;
const ORIGIN="https://paisarule.com";

const SECRET_NAMES=Object.freeze([
    "PAISARULE_LOAN_DRAFT_GATEWAY_SECRET",
    "PAISARULE_CUSTOMER_GATEWAY_SECRET",
    "PAISARULE_CUSTOMER_WRITE_GATEWAY_SECRET",
    "PAISARULE_OWNER_AUTH_GATEWAY_SECRET_HEX",
    "PAISARULE_OWNER_AUTH_RATE_SECRET_HEX",
    "PAISARULE_OWNER_EMAIL_ENCRYPTION_KEY_HEX"
]);

function unavailable(){
    return new Response(null,{
        status:503,
        headers:{"cache-control":"no-store"}
    });
}

function disabled(reason){
    return Object.freeze({
        enabled:false,reason,
        async handle(){return unavailable();}
    });
}

function independentSecret(env,secret){
    return typeof secret==="string"&&
        HASH.test(secret)&&
        !SECRET_NAMES.some(name=>
            typeof env[name]==="string"&&
            env[name].toLowerCase()===secret
        );
}

export function isLoanDocumentStorageRoute(pathname){
    return pathname===ROUTE;
}

export function createLoanDocumentStorageRuntime({
    env,sourceApproved=false
}={}){

    if(sourceApproved!==true||!env){
        return disabled("SOURCE_RELEASE_NOT_APPROVED");
    }

    if(env.PAISARULE_LOAN_DOCUMENT_STORAGE_RELEASE_APPROVED!=="1"){
        return disabled("STORAGE_RELEASE_NOT_APPROVED");
    }

    const secret=env.PAISARULE_LOAN_DOCUMENT_STORAGE_SECRET_HEX;

    if(!independentSecret(env,secret)){
        return disabled("INDEPENDENT_STORAGE_SECRET_REQUIRED");
    }

    const rawLimit=env.PAISARULE_LOAN_DOCUMENT_MAX_BYTES;

    if(typeof rawLimit!=="string"||
        !/^[1-9][0-9]*$/.test(rawLimit)){
        return disabled("EXPLICIT_DOCUMENT_SIZE_POLICY_REQUIRED");
    }

    const maxFileBytes=Number(rawLimit);

    if(!Number.isSafeInteger(maxFileBytes)||
        maxFileBytes>8388608){
        return disabled("INVALID_DOCUMENT_SIZE_POLICY");
    }

    const bucket=env.PAISARULE_LOAN_DOCUMENTS_R2;
    const namespace=env.PAISARULE_LOAN_DOCUMENT_NONCE;

    if(typeof bucket?.put!=="function"||
        typeof bucket?.get!=="function"){
        return disabled("PRIVATE_DOCUMENT_BUCKET_REQUIRED");
    }

    if(typeof namespace?.idFromName!=="function"||
        typeof namespace?.get!=="function"){
        return disabled("DURABLE_NONCE_NAMESPACE_REQUIRED");
    }

    const policy=Object.freeze({maxFileBytes});

    const isReleased=()=>
        sourceApproved===true&&
        env.PAISARULE_LOAN_DOCUMENT_STORAGE_RELEASE_APPROVED==="1"&&
        env.PAISARULE_LOAN_DOCUMENT_STORAGE_SECRET_HEX===secret&&
        independentSecret(env,secret)&&
        env.PAISARULE_LOAN_DOCUMENT_MAX_BYTES===rawLimit&&
        env.PAISARULE_LOAN_DOCUMENTS_R2===bucket&&
        env.PAISARULE_LOAN_DOCUMENT_NONCE===namespace;

    try{
        const storage=createLoanDocumentR2Storage({
            bucket,policy,isReleased
        });

        const admitNonce=createLoanDocumentNonceAdmission({
            namespace,isReleased
        });

        const handler=createLoanDocumentStorageHandler({
            origin:ORIGIN,secret,storage,policy,
            isReleased,admitNonce
        });

        return Object.freeze({
            enabled:true,
            async handle(request){
                if(!isReleased())return unavailable();
                return handler.handle(request);
            }
        });

    }catch{
        return disabled("STORAGE_RUNTIME_INITIALIZATION_FAILED");
    }
}