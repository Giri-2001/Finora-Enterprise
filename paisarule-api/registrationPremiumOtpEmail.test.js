"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  createPremiumOtpEmail
} = require("./registrationPremiumOtpEmail");

const {
  createBrandedResendTransport
} = require("./registrationBrandedResendTransport");

const TYPES = [
  "REGISTRATION_VERIFY",
  "ADMIN_EMAIL_VERIFY",
  "ADMIN_LOGIN"
];

for (const type of TYPES) {
  test(`D471 premium email ${type}`, () => {
    const mail = createPremiumOtpEmail({
      type,
      code: "123456"
    });

    assert.equal(
      mail.from,
      "PAISARULE <noreply@paisarule.com>"
    );
    assert.equal(mail.reply_to, "girish@paisarule.com");
    assert.match(mail.html, /123456/);
    assert.match(mail.text, /123456/);
    assert.match(mail.html, /cid:paisarule-official-brand/);
    assert.match(mail.html, /border-radius:50%/);
    assert.match(mail.html, /mailto:girish@paisarule.com/);
    assert.match(mail.html, /PAISARULE Official Logo/);
    assert.equal(mail.attachments.length, 1);
  });
}

test("D471 invalid code rejected", () => {
  assert.throws(
    () => createPremiumOtpEmail({
      type: "REGISTRATION_VERIFY",
      code: "12345"
    }),
    /INVALID_OTP_CODE/
  );
});

test("D471 unknown email type rejected", () => {
  assert.throws(
    () => createPremiumOtpEmail({
      type: "UNKNOWN",
      code: "123456"
    }),
    /INVALID_OTP_EMAIL_TYPE/
  );
});

test("D471 invalid expiry rejected", () => {
  assert.throws(
    () => createPremiumOtpEmail({
      type: "ADMIN_LOGIN",
      code: "123456",
      expiresInMinutes: 0
    }),
    /INVALID_OTP_EXPIRY/
  );
});

test("D471 OTP transport mock validates premium payload", async () => {
  let calls = 0;

  const transport = createBrandedResendTransport({
    apiKey: "re_" + "a".repeat(32),
    fetchImpl: async (_, options) => {
      calls++;

      const data = JSON.parse(options.body);

      assert.deepEqual(data.to, ["testowner@gmail.com"]);
      assert.equal(data.reply_to, "girish@paisarule.com");
      assert.match(data.html, /123456/);
      assert.equal(data.attachments.length, 1);

      return {
        status: 201,
        json: async () => ({
          id: "11111111-1111-4111-8111-111111111111"
        })
      };
    }
  });

  const message = {
    ...createPremiumOtpEmail({
      type: "REGISTRATION_VERIFY",
      code: "123456"
    }),
    to: "testowner@gmail.com"
  };

  const result = await transport.sendMail(message);

  assert.equal(result.accepted, true);
  assert.equal(calls, 1);
});

test("D471-R2 readable premium email typography", () => {
  const mail = createPremiumOtpEmail({
    type: "REGISTRATION_VERIFY",
    code: "123456"
  });

  assert.match(mail.html, /font-size:26px/);
  assert.match(mail.html, /font-size:17px/);
  assert.match(mail.html, /font-size:38px/);
  assert.match(mail.html, /font-size:16px/);

  assert.match(mail.html, /border-radius:50%/);
  assert.match(mail.html, /cid:paisarule-official-brand/);
  assert.equal(mail.reply_to, "girish@paisarule.com");
});

test("D471-R2 all OTP types preserve premium typography", () => {
  for (const type of [
    "REGISTRATION_VERIFY",
    "ADMIN_EMAIL_VERIFY",
    "ADMIN_LOGIN"
  ]) {
    const mail = createPremiumOtpEmail({
      type,
      code: "123456"
    });

    assert.match(mail.html, /font-size:38px/);
    assert.match(mail.html, /font-size:17px/);
    assert.match(mail.html, /font-size:16px/);
    assert.match(mail.html, /PAISARULE Official Logo/);
  }
});

test("D472-R1 premium spacing and line heights", () => {
  for (const type of [
    "REGISTRATION_VERIFY",
    "ADMIN_EMAIL_VERIFY",
    "ADMIN_LOGIN"
  ]) {
    const mail = createPremiumOtpEmail({
      type,
      code: "123456"
    });

    assert.match(mail.html, /padding:24px 24px/);
    assert.match(mail.html, /margin:0 0 14px/);
    assert.match(mail.html, /line-height:1\.6/);
    assert.match(mail.html, /margin:14px auto/);
    assert.match(mail.html, /margin-top:16px/);
    assert.match(mail.html, /padding:18px 16px/);
    assert.match(mail.html, /font-size:38px/);
    assert.match(mail.html, /cid:paisarule-official-brand/);
    assert.equal(mail.reply_to, "girish@paisarule.com");
  }
});