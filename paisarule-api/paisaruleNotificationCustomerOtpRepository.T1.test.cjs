"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    createRepository
} = require("./paisaruleNotificationCustomerOtpRepository.T1.cjs");

const scope = {
    role:"OWNER",
    ownerId:"10000000-0000-4000-8000-000000000001",
    businessId:"10000000-0000-4000-8000-000000000002",
    branchId:"10000000-0000-4000-8000-000000000003"
};

const customerId = "PAISA-CUS-999999";

function fixture() {
    const data = {
        email:"customer@example.invalid",
        state:null,
        preference:null,
        now:1800000000000,
        consentEvents:[],
        toggleCalls:[],
        queries:[]
    };

    const client = {
        async query(sql,args=[]) {
            const text = sql.replace(/\s+/g," ").trim();

            data.queries.push({text,args});

            if (text.startsWith(
                "SELECT floor("
            )) {
                return {
                    rowCount:1,
                    rows:[{now_ms:String(data.now)}]
                };
            }

            if (text.startsWith(
                "INSERT INTO public.paisarule_customer_notification_otp_t1"
            )) {
                return {rowCount:1,rows:[]};
            }

            if (text.startsWith(
                "SELECT state FROM public.paisarule_customer_notification_otp_t1"
            )) {
                return {
                    rowCount:1,
                    rows:[{state:data.state}]
                };
            }

            if (text.startsWith(
                "UPDATE public.paisarule_customer_notification_otp_t1"
            )) {
                data.state = JSON.parse(args[4]);

                return {rowCount:1,rows:[]};
            }

            if (text.startsWith(
                "SELECT enabled,verified_email,"
            )) {
                return {
                    rowCount:data.preference ? 1 : 0,
                    rows:data.preference
                        ? [data.preference]
                        : []
                };
            }

            if (text.startsWith(
                "UPDATE public.paisarule_notification_preferences"
            )) {
                assert.equal(
                    data.preference.enabled,
                    false
                );

                data.preference.verified_email = args[4];
                data.preference.email_verified_at = args[5];
                data.preference.consent_at = args[5];

                return {
                    rowCount:1,
                    rows:[{enabled:false,revision:"2"}]
                };
            }

            if (text.startsWith(
                "INSERT INTO public.paisarule_customer_notification_consent_t1"
            )) {
                data.consentEvents.push(args);
                return {rowCount:1,rows:[]};
            }

            throw Error("UNEXPECTED_MOCK_QUERY");
        }
    };

    const repository = createRepository({
        secret:crypto.randomBytes(32),

        readCustomer:async()=>({
            email:data.email
        }),

        setPreference:async(
            _client,_scope,_id,enabled
        )=>{
            data.toggleCalls.push(enabled);

            data.preference = {
                ...data.preference,
                enabled
            };
        }
    });

    async function send() {
        return repository.issueInternal(
            client,scope,customerId,true
        );
    }

    async function activate(issued) {
        return repository.confirmDeliveryInternal(
            client,scope,customerId,
            issued.delivery.challengeId,true
        );
    }

    async function verify(issued,code) {
        return repository.verifyInTransaction(
            client,scope,customerId,
            issued.delivery.challengeId,
            code ?? issued.delivery.code
        );
    }

    return {
        data,client,repository,send,activate,verify
    };
}

test("01 - issue persists digest not plaintext",async()=>{
    const f = fixture();
    const issued = await f.send();

    assert.equal(issued.status,"ISSUED");
    assert.equal(Object.hasOwn(f.data.state,"code"),false);
    assert.match(f.data.state.digest,/^[a-f0-9]{64}$/);
    assert.equal(f.data.state.status,"PENDING_DELIVERY");
});

test("02 - OTP uses database server clock",async()=>{
    const f = fixture();
    const issued = await f.send();

    assert.equal(
        issued.delivery.expiresAt,
        f.data.now+600000
    );
});

test("03 - verification state uses row locking",async()=>{
    const f = fixture();
    await f.send();

    assert.ok(f.data.queries.some(
        query=>query.text.includes("FOR UPDATE")
    ));
});

test("04 - pending delivery cannot verify",async()=>{
    const f = fixture();
    const issued = await f.send();

    assert.equal(
        (await f.verify(issued)).status,
        "OTP_NOT_ACTIVE"
    );
});

test("05 - delivered OTP verification consumes challenge",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);

    const result = await f.verify(issued);

    assert.equal(result.status,"VERIFIED");
    assert.equal(f.data.state.status,"CONSUMED");
    assert.equal(f.data.state.digest,null);
});

test("06 - successful verification leaves toggle OFF",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);

    const result = await f.verify(issued);

    assert.deepEqual(f.data.toggleCalls,[false]);
    assert.equal(result.enabled,false);
    assert.equal(f.data.preference.enabled,false);
});

test("07 - consent evidence recorded",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);
    await f.verify(issued);

    assert.equal(f.data.consentEvents.length,1);
    assert.equal(
        f.data.consentEvents[0][5],
        f.data.email
    );
    assert.equal(
        f.data.consentEvents[0][6],
        "CUSTOMER_NOTIFICATION_CONSENT_V1"
    );
});

test("08 - incorrect attempts actually persisted",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);

    const wrong = issued.delivery.code === "000000"
        ? "111111" : "000000";

    const result = await f.verify(issued,wrong);

    assert.equal(result.status,"OTP_INCORRECT");
    assert.equal(f.data.state.failedAttempts,1);
    assert.equal(f.data.consentEvents.length,0);
});

test("09 - changed email invalidates challenge",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);

    f.data.email = "changed@example.invalid";

    const result = await f.verify(issued);

    assert.equal(result.status,"EMAIL_CHANGED");
    assert.equal(f.data.state.digest,null);
    assert.equal(f.data.state.status,"FAILED");
    assert.equal(f.data.consentEvents.length,0);
});

test("10 - stale OTP cannot record second consent",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);
    await f.verify(issued);

    const replay = await f.verify(issued);

    assert.equal(replay.status,"OTP_NOT_ACTIVE");
    assert.equal(f.data.consentEvents.length,1);
});

test("11 - verified customer does not need another OTP",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);
    await f.verify(issued);

    assert.equal(
        (await f.send()).status,
        "ALREADY_VERIFIED"
    );
});

test("12 - repository does not begin or commit transaction",async()=>{
    const f = fixture();
    const issued = await f.send();

    await f.activate(issued);
    await f.verify(issued);

    assert.ok(
        f.data.queries.every(query=>
            !/^(BEGIN|COMMIT|ROLLBACK)\b/.test(query.text)
        )
    );
});