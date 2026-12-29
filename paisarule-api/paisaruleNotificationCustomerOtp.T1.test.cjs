"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    createCustomerOtpCore,
    OTP_VALIDITY_MS,
    RESEND_COOLDOWN_MS,
    RATE_WINDOW_MS
} = require("./paisaruleNotificationCustomerOtp.T1.cjs");

const {
    createPremiumOtpEmail
} = require("./paisaruleNotificationCustomerOtpEmail.T1.cjs");

const {
    createCustomerBrandedResendTransport
} = require("./paisaruleNotificationCustomerOtpTransport.T1.cjs");

const core = createCustomerOtpCore({
    secret: crypto.randomBytes(32)
});

const scope = Object.freeze({
    role: "OWNER",
    ownerId: "10000000-0000-4000-8000-000000000001",
    businessId: "10000000-0000-4000-8000-000000000002",
    branchId: "10000000-0000-4000-8000-000000000003"
});

const customerId = "PAISA-CUS-999999";
const email = "customer@example.invalid";
const now = 1800000000000;

function issue(overrides = {}) {
    return core.issue({
        scope,
        customerId,
        email,
        now,
        consentConfirmed: true,
        ...overrides
    });
}

function active(issued) {
    return core.confirmDelivery({
        state: issued.state,
        challengeId: issued.state.challengeId,
        accepted: true,
        now: issued.state.issuedAt + 100
    }).state;
}

function verify(issued, state, overrides = {}) {
    return core.verify({
        scope,
        customerId,
        email,
        now: state.issuedAt + 500,
        challengeId: state.challengeId,
        code: issued.code,
        state,
        ...overrides
    });
}

function wrong(code) {
    return code === "000000" ? "111111" : "000000";
}

function mail() {
    return createPremiumOtpEmail({
        type: "CUSTOMER_NOTIFICATION_CONSENT",
        code: "123456",
        businessName: "Test Business",
        customerId,
        expiresInMinutes: 10
    });
}

test("01 - independent secret required", () => {
    assert.throws(() => createCustomerOtpCore());
});

test("02 - six digit random OTP", () => {
    assert.match(issue().code, /^\d{6}$/);
});

test("03 - exact 10 minute validity", () => {
    const value = issue();
    assert.equal(
        value.state.expiresAt - value.state.issuedAt,
        OTP_VALIDITY_MS
    );
    assert.equal(OTP_VALIDITY_MS, 600000);
});

test("04 - no plaintext OTP state field", () => {
    const value = issue();
    assert.equal(Object.hasOwn(value.state, "code"), false);
    assert.match(value.state.digest, /^[a-f0-9]{64}$/);
});

test("05 - explicit consent confirmation required", () => {
    assert.equal(
        issue({consentConfirmed:false}).status,
        "CONSENT_CONFIRMATION_REQUIRED"
    );
});

test("06 - non-owner scope denied", () => {
    assert.throws(() => issue({
        scope:{...scope,role:"CUSTOMER"}
    }));
});

test("07 - invalid customer ID denied", () => {
    assert.throws(() => issue({
        customerId:"INVALID"
    }));
});

test("08 - absent email denied", () => {
    assert.throws(() => issue({email:null}));
});

test("09 - pending delivery cannot verify", () => {
    const value = issue();
    assert.equal(
        verify(value,value.state).status,
        "OTP_NOT_ACTIVE"
    );
});

test("10 - provider acceptance activates challenge", () => {
    assert.equal(active(issue()).status,"ACTIVE");
});

test("11 - failed delivery invalidates challenge", () => {
    const value = issue();

    const delivery = core.confirmDelivery({
        state:value.state,
        challengeId:value.state.challengeId,
        accepted:false,
        now:now+100
    });

    assert.equal(delivery.state.status,"FAILED");
    assert.equal(delivery.state.digest,null);
});

test("12 - correct OTP verifies consent", () => {
    const value = issue();
    const output = verify(value,active(value));

    assert.equal(output.status,"VERIFIED");
    assert.equal(output.verifiedEmail,email);
    assert.equal(output.state.status,"CONSUMED");
    assert.equal(output.state.digest,null);
});

test("13 - verification does not enable notifications", () => {
    const value = issue();
    const output = verify(value,active(value));

    assert.equal(Object.hasOwn(output,"enabled"),false);
    assert.equal(Object.hasOwn(output.state,"enabled"),false);
});

test("14 - OTP replay denied", () => {
    const value = issue();
    const consumed = verify(value,active(value)).state;

    assert.equal(
        verify(value,consumed).status,
        "OTP_NOT_ACTIVE"
    );
});

test("15 - valid immediately before expiry", () => {
    const value = issue();
    assert.equal(
        verify(value,active(value),{
            now:now+599999
        }).status,
        "VERIFIED"
    );
});

test("16 - exact expiry boundary denied", () => {
    const value = issue();
    assert.equal(
        verify(value,active(value),{
            now:now+600000
        }).status,
        "OTP_EXPIRED"
    );
});

test("17 - changed email cannot verify", () => {
    const value = issue();
    assert.equal(
        verify(value,active(value),{
            email:"other@example.invalid"
        }).status,
        "EMAIL_CHANGED"
    );
});

test("18 - other business scope denied", () => {
    const value = issue();

    assert.throws(() => verify(
        value,
        active(value),
        {
            scope:{
                ...scope,
                businessId:"20000000-0000-4000-8000-000000000001"
            }
        }
    ));
});

test("19 - other customer scope denied", () => {
    const value = issue();

    assert.throws(() => verify(
        value,
        active(value),
        {customerId:"PAISA-CUS-999998"}
    ));
});

test("20 - resend cooldown enforced", () => {
    const value = issue();

    assert.equal(
        issue({
            previous:active(value),
            now:now+59999
        }).status,
        "RESEND_COOLDOWN"
    );
});

test("21 - resend allowed after sixty seconds", () => {
    const value = issue();

    const resent = issue({
        previous:active(value),
        now:now+RESEND_COOLDOWN_MS
    });

    assert.equal(resent.status,"ISSUED");

    assert.notEqual(
        resent.state.challengeId,
        value.state.challengeId
    );

    assert.notEqual(resent.code,value.code);
    assert.equal(resent.state.sendCount,2);
});

test("22 - previous challenge rejected after resend", () => {
    const value = issue();

    const resent = issue({
        previous:active(value),
        now:now+60000
    });

    assert.equal(
        verify(resent,active(resent),{
            challengeId:value.state.challengeId,
            code:value.code
        }).status,
        "STALE_CHALLENGE"
    );
});

test("23 - old digits fail on newly issued challenge", () => {
    const value = issue();

    const resent = issue({
        previous:active(value),
        now:now+60000
    });

    assert.equal(
        verify(resent,active(resent),{
            code:value.code
        }).status,
        "OTP_INCORRECT"
    );
});

test("24 - incorrect attempts counted", () => {
    const value = issue();

    const output = verify(value,active(value),{
        code:wrong(value.code)
    });

    assert.equal(output.status,"OTP_INCORRECT");
    assert.equal(output.state.failedAttempts,1);
});

test("25 - five incorrect attempts lock challenge", () => {
    const value = issue();
    let state = active(value);

    for(let i=0;i<5;i++) {
        state = verify(value,state,{
            code:wrong(value.code)
        }).state;
    }

    assert.equal(state.failedAttempts,5);
    assert.equal(state.status,"LOCKED");
    assert.equal(state.digest,null);
});

test("26 - resend does not reset incorrect attempts", () => {
    const value = issue();

    const failed = verify(value,active(value),{
        code:wrong(value.code)
    });

    const resent = issue({
        previous:failed.state,
        now:now+60000
    });

    assert.equal(resent.state.failedAttempts,1);
});

test("27 - maximum five sends per hour", () => {
    let previous = null;

    for(let i=0;i<5;i++) {
        const value = issue({
            previous,
            now:now+i*60000
        });

        assert.equal(value.status,"ISSUED");
        previous = active(value);
    }

    assert.equal(
        issue({
            previous,
            now:now+300000
        }).status,
        "RATE_LIMITED"
    );
});

test("28 - rate window expires after one hour", () => {
    const value = issue();

    const next = issue({
        previous:active(value),
        now:now+RATE_WINDOW_MS
    });

    assert.equal(next.state.sendCount,1);
    assert.equal(next.state.failedAttempts,0);
});

test("29 - wrong challenge delivery rejected", () => {
    const value = issue();

    assert.equal(
        core.confirmDelivery({
            state:value.state,
            challengeId:"stale",
            accepted:true,
            now:now+100
        }).status,
        "STALE_CHALLENGE"
    );
});

test("30 - premium email sender name Paisarule", () => {
    assert.equal(
        mail().from,
        "Paisarule <noreply@paisarule.com>"
    );
});

test("31 - premium email original brand attachment", () => {
    assert.equal(mail().attachments.length,1);
    assert.equal(
        mail().attachments[0].content_id,
        "paisarule-official-brand"
    );
});

test("32 - email displays ten minute expiry", () => {
    assert.match(mail().text,/10 minutes/);
    assert.match(mail().html,/10 minutes/);
});

test("33 - email describes customer consent and scope", () => {
    assert.match(mail().text,/consent/i);
    assert.match(mail().text,/loan, collection/i);
    assert.match(mail().text,/Test Business/);
    assert.match(mail().text,/PAISA-CUS-999999/);
});

test("34 - customer OTP cannot be used as login template", () => {
    assert.throws(() => createPremiumOtpEmail({
        type:"ADMIN_LOGIN",
        code:"123456",
        businessName:"Test Business",
        customerId,
        expiresInMinutes:10
    }));
});

test("35 - premium email denies five minute expiry", () => {
    assert.throws(() => createPremiumOtpEmail({
        type:"CUSTOMER_NOTIFICATION_CONSENT",
        code:"123456",
        businessName:"Test Business",
        customerId,
        expiresInMinutes:5
    }));
});

test("36 - business name HTML escaping", () => {
    const output = createPremiumOtpEmail({
        type:"CUSTOMER_NOTIFICATION_CONSENT",
        code:"123456",
        businessName:"A < B",
        customerId,
        expiresInMinutes:10
    });

    assert.match(output.html,/A &lt; B/);
});

test("37 - mock Resend transport exact sender and recipient", async () => {
    let requests = 0;

    const transport = createCustomerBrandedResendTransport({
        apiKey:"re_"+"x".repeat(24),

        fetchImpl:async (url, options) => {
            requests++;

            assert.equal(
                url,
                "https://api.resend.com/emails"
            );

            const body = JSON.parse(options.body);

            assert.equal(
                body.from,
                "Paisarule <noreply@paisarule.com>"
            );

            assert.deepEqual(body.to,[email]);

            assert.match(
                options.headers["Idempotency-Key"],
                /^paisarule-customer-consent-otp-/
            );

            return {
                status:200,
                json:async()=>({
                    id:"10000000-0000-4000-8000-000000000004"
                })
            };
        }
    });

    const result = await transport.sendMail(
        {...mail(),to:email},
        "a".repeat(64)
    );

    assert.equal(result.accepted,true);
    assert.equal(requests,1);
});

test("38 - delivery timeout cannot activate OTP", async () => {
    const transport = createCustomerBrandedResendTransport({
        apiKey:"re_"+"x".repeat(24),
        fetchImpl:async()=>{throw Error("MOCK_TIMEOUT");}
    });

    const result = await transport.sendMail(
        {...mail(),to:email},
        "b".repeat(64)
    );

    assert.equal(result.accepted,false);
    assert.equal(result.uncertain,true);
});