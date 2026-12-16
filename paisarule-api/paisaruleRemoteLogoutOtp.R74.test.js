"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    randomUUID,
    randomBytes
} = require("node:crypto");

const {
    createRemoteLogoutOtp
} = require("./paisaruleRemoteLogoutOtp.R74.js");

const {
    createRemoteLogoutMail
} = require("./paisaruleRemoteLogoutMail.R74.js");

const {
    createRecoveryOtpCore
} = require("./paisaruleRecoveryOtpCore.D521.js");

function fixture() {

    const secretHex =
        randomBytes(32).toString("hex");

    const core =
        createRemoteLogoutOtp({secretHex});

    const identity = {

        ownerId: randomUUID(),
        businessId: randomUUID(),
        branchId: randomUUID(),
        sessionId: randomUUID(),

        email: "owner@gmail.com"
    };

    const now = 1800000000000;

    const issued =
        core.create({identity, now});

    return {
        core,
        identity,
        now,
        issued,
        secretHex
    };
}

function verify(f, extra = {}) {

    return f.core.verify({

        record: f.issued.record,
        identity: f.identity,
        code: f.issued.code,
        now: f.now,

        ...extra
    });
}

test("OTP contains six digits", () => {

    const f = fixture();

    assert.match(f.issued.code, /^[0-9]{6}$/);

    assert.equal(
        Object.hasOwn(f.issued.record, "code"),
        false
    );
});

test("OTP validity exactly five minutes", () => {

    const f = fixture();

    assert.equal(
        f.issued.record.expiresAt - f.now,
        300000
    );
});

test("Valid OTP accepted", () => {

    assert.equal(
        verify(fixture()).status,
        "VERIFIED"
    );
});

test("OTP expires at exactly 300 seconds", () => {

    const f = fixture();

    assert.equal(
        verify(f, {
            now: f.now + 300000
        }).status,
        "OTP_EXPIRED"
    );
});

test("OTP accepted before expiry", () => {

    const f = fixture();

    assert.equal(
        verify(f, {
            now: f.now + 299999
        }).status,
        "VERIFIED"
    );
});

test("Five incorrect attempts lock challenge", () => {

    const f = fixture();

    let record = f.issued.record;

    let result;

    for (let i = 0; i < 5; i++) {

        result = verify(f, {
            record,
            code: "INVALID"
        });

        record = result.record;
    }

    assert.equal(result.status, "OTP_LOCKED");
    assert.equal(record.attempts, 5);

    assert.equal(
        verify(f, {record}).status,
        "OTP_LOCKED"
    );
});

test("Consumed OTP cannot be reused", () => {

    const f = fixture();

    const result = verify(f);

    assert.equal(
        verify(f, {
            record: result.record
        }).status,
        "UNAVAILABLE"
    );
});

test("Revoked OTP cannot be reused", () => {

    const f = fixture();

    assert.equal(
        verify(f, {
            record: {
                ...f.issued.record,
                revoked: true
            }
        }).status,
        "UNAVAILABLE"
    );
});

for (const field of [
    "ownerId",
    "businessId",
    "branchId",
    "sessionId"
]) {

    test("Different " + field + " rejected", () => {

        const f = fixture();

        assert.equal(
            verify(f, {
                identity: {
                    ...f.identity,
                    [field]: randomUUID()
                }
            }).status,
            "INVALID"
        );
    });
}

test("Different Gmail rejected", () => {

    const f = fixture();

    assert.equal(
        verify(f, {
            identity: {
                ...f.identity,
                email: "different@gmail.com"
            }
        }).status,
        "INVALID"
    );
});

test("Changing session in stored record breaks HMAC", () => {

    const f = fixture();

    const sessionId = randomUUID();

    assert.equal(
        verify(f, {

            identity: {
                ...f.identity,
                sessionId
            },

            record: {
                ...f.issued.record,
                sessionId
            }

        }).status,
        "OTP_INVALID"
    );
});

test("Resend cooldown exactly sixty seconds", () => {

    const f = fixture();

    const args = {
        record: f.issued.record,
        identity: f.identity
    };

    assert.equal(
        f.core.canResend({
            ...args,
            now: f.now + 59999
        }),
        false
    );

    assert.equal(
        f.core.canResend({
            ...args,
            now: f.now + 60000
        }),
        true
    );
});

test("Password recovery OTP cannot authorize logout", () => {

    const f = fixture();

    const passwordCore =
        createRecoveryOtpCore({
            secretHex: f.secretHex
        });

    const old = passwordCore.create({
        ownerId: f.identity.ownerId,
        email: f.identity.email,
        now: f.now
    });

    assert.equal(
        verify(f, {

            record: {
                ...f.issued.record,
                codeDigest: old.record.codeDigest
            },

            code: old.code

        }).status,
        "OTP_INVALID"
    );
});

test("Remote Logout OTP cannot authorize password reset", () => {

    const f = fixture();

    const passwordCore =
        createRecoveryOtpCore({
            secretHex: f.secretHex
        });

    const old = passwordCore.create({
        ownerId: f.identity.ownerId,
        email: f.identity.email,
        now: f.now
    });

    const result = passwordCore.verify({

        record: {
            ...old.record,
            codeDigest: f.issued.record.codeDigest
        },

        code: f.issued.code,
        now: f.now
    });

    assert.notEqual(
        result.status,
        "VERIFIED"
    );
});

test("Mail uses verified registered Gmail", async () => {

    let sent;

    const mail = createRemoteLogoutMail({

        transport: {

            async sendMail(args) {

                sent = args;
                return {accepted: true};
            }
        }
    });

    const result = await mail.sendOtp({

        recipient: {
            verified: true,
            approvalStatus: "SELF_REGISTERED",
            email: "owner@gmail.com"
        },

        code: "012345"
    });

    assert.equal(result.accepted, true);
    assert.equal(sent.to, "owner@gmail.com");
    assert.match(sent.text, /5 minutes/);
    assert.match(sent.subject, /Device Logout/);
});

test("Unverified Gmail denied before mail delivery", async () => {

    const mail = createRemoteLogoutMail({

        transport: {
            async sendMail() {
                throw Error("UNEXPECTED_MAIL");
            }
        }
    });

    await assert.rejects(

        mail.sendOtp({

            recipient: {
                verified: false,
                approvalStatus: "APPROVED",
                email: "owner@gmail.com"
            },

            code: "012345"
        }),

        /INVALID_VERIFIED_RECIPIENT/
    );
});

test("Invalid recipient domain denied", async () => {

    const mail = createRemoteLogoutMail({

        transport: {
            async sendMail() {
                throw Error("UNEXPECTED_MAIL");
            }
        }
    });

    await assert.rejects(

        mail.sendOtp({

            recipient: {
                verified: true,
                approvalStatus: "APPROVED",
                email: "owner@example.com"
            },

            code: "012345"
        }),

        /INVALID_VERIFIED_RECIPIENT/
    );
});