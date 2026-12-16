"use strict";

const test=require("node:test");

const assert=require("node:assert/strict");

const {
    randomUUID
}=require("node:crypto");

const {
    createRemoteLogoutResolver
}=require("./remoteLogoutResolver.R88.js");

const {
    createRemoteLogoutIdentity
}=require("./remoteLogoutIdentity.R83.js");

async function fixture(){

    const secretHex="a".repeat(64);

    const now=Date.now();

    const owner={

        owner_id:randomUUID(),

        business_id:randomUUID(),

        branch_id:randomUUID(),

        username:"testowner",

        owner_email:"testowner@gmail.com",

        approval_status:"SELF_REGISTERED",

        password_hash:"synthetic-password-hash"
    };

    const recipient={

        verified:true,

        registrationIntentId:owner.owner_id,

        username:owner.username,

        email:owner.owner_email,

        approvalStatus:owner.approval_status
    };

    const session={

        session_id:randomUUID(),

        owner_id:owner.owner_id,

        branch_id:owner.branch_id,

        revoked_at:null,

        expires_at:new Date(now+3600000)
    };

    const identities=
        createRemoteLogoutIdentity({

            secretHex,

            async verifiedRecipient(){

                return recipient;
            }
        });

    const identity=await identities.resolveIdentity({

        client:{
            async query(){}
        },

        owner,

        registrationIntentId:owner.owner_id,

        session
    });

    const intent={

        intent_id:randomUUID(),

        intent_digest:"b".repeat(64),

        owner_id:owner.owner_id,

        business_id:owner.business_id,

        branch_id:owner.branch_id,

        target_session_id:session.session_id,

        recipient_digest:
            identity.recipientDigest,

        credential_binding_digest:
            identity.credentialBindingDigest
    };

    const options={};

    const queries=[];

    let intentReads=0;

    const client={

        async query(sql,params){

            const q=sql.trim();

            queries.push({
                sql:q,
                params
            });

            let row;

            if(
                q.includes(
                    "paisarule_remote_logout_intents"
                )
            ){

                intentReads++;

                if(
                    options.noIntent ||
                    (
                        options.intentRevoked &&
                        intentReads>1
                    )
                ){

                    return {
                        rowCount:0,
                        rows:[]
                    };
                }

                row={...intent};

                if(
                    options.changedTarget &&
                    intentReads>1
                ){

                    row.target_session_id=
                        randomUUID();
                }

            }else if(

                q.includes(
                    "paisarule_owner_credentials"
                )

            ){

                row=options.noOwner
                    ? null
                    : owner;

            }else if(

                q.includes(
                    "paisarule_owner_sessions"
                )

            ){

                row=options.noSession
                    ? null
                    : session;

            }else{

                throw Error(
                    "UNEXPECTED_TEST_QUERY"
                );
            }

            return {

                rowCount:row ? 1 : 0,

                rows:row ? [row] : []
            };
        }
    };

    const resolver=createRemoteLogoutResolver({

        secretHex,

        identities,

        lockedIdentity:{

            async lookupLocked(client,input){

                if(options.noEvidence){

                    return null;
                }

                if(

                    input.username!==owner.username ||

                    input.email!==owner.owner_email

                ){
                    return null;
                }

                return {

                    ownerId:owner.owner_id,

                    username:owner.username,

                    businessId:owner.business_id,

                    branchId:owner.branch_id,

                    recipientEmail:
                        options.wrongEmail
                            ? "other@gmail.com"
                            : recipient.email,

                    approvalStatus:
                        owner.approval_status
                };
            }
        }
    });

    return {

        resolver,

        owner,

        recipient,

        session,

        intent,

        options,

        queries,

        client
    };
}

async function resolve(f,digest=f.intent.intent_digest){

    return f.resolver.resolveLockedIdentity(

        f.client,

        f.intent.intent_id,

        digest
    );
}

test("Authoritative owner and session resolved",async()=>{

    const f=await fixture();

    const r=await resolve(f);

    assert.equal(r.verified,true);

    assert.equal(
        r.ownerId,
        f.owner.owner_id
    );

    assert.equal(
        r.sessionId,
        f.session.session_id
    );
});

test("Wrong recovery digest rejected before owner lock",async()=>{

    const f=await fixture();

    assert.equal(

        await resolve(
            f,
            "c".repeat(64)
        ),

        null
    );

    assert.equal(
        f.queries.length,
        1
    );
});

test("Owner locked before intent and session",async()=>{

    const f=await fixture();

    await resolve(f);

    assert.match(

        f.queries[1].sql,

        /FOR UPDATE OF c,a,p,u,b,br/
    );

    assert.match(

        f.queries[2].sql,

        /FOR UPDATE/
    );

    assert.match(

        f.queries[3].sql,

        /FOR UPDATE/
    );
});

for(const [name,option] of [

    ["Missing recovery intent","noIntent"],

    ["Ineligible owner","noOwner"],

    ["Unverified Gmail evidence","noEvidence"],

    ["Different registered Gmail","wrongEmail"],

    ["Revoked recovery intent","intentRevoked"],

    ["Changed target session","changedTarget"],

    ["Missing previous session","noSession"]

]){

    test(name+" rejected",async()=>{

        const f=await fixture();

        f.options[option]=true;

        assert.equal(
            await resolve(f),
            null
        );
    });
}

test("Changed password invalidates recovery",async()=>{

    const f=await fixture();

    f.owner.password_hash=
        "different-password-hash";

    assert.equal(
        await resolve(f),
        null
    );
});

test("Changed registered email invalidates recovery",async()=>{

    const f=await fixture();

    f.owner.owner_email=
        "changed@gmail.com";

    f.recipient.email=
        f.owner.owner_email;

    assert.equal(
        await resolve(f),
        null
    );
});

test("Changed business scope rejected",async()=>{

    const f=await fixture();

    f.owner.business_id=randomUUID();

    assert.equal(
        await resolve(f),
        null
    );
});

test("Changed branch scope rejected",async()=>{

    const f=await fixture();

    f.owner.branch_id=randomUUID();

    assert.equal(
        await resolve(f),
        null
    );
});

test("Revoked previous session rejected",async()=>{

    const f=await fixture();

    f.session.revoked_at=new Date();

    assert.equal(
        await resolve(f),
        null
    );
});

test("Resolver never changes owner or session records",async()=>{

    const f=await fixture();

    await resolve(f);

    assert.equal(

        f.queries.every(

            q=>q.sql.startsWith("SELECT")
        ),

        true
    );
});

test("Invalid intent input rejected before database query",async()=>{

    const f=await fixture();

    const r=
        await f.resolver.resolveLockedIdentity(

            f.client,

            "invalid",

            f.intent.intent_digest
        );

    assert.equal(r,null);

    assert.equal(
        f.queries.length,
        0
    );
});