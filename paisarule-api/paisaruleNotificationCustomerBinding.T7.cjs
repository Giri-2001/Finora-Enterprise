"use strict";

const UUID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(code) {
    throw new Error(code);
}

function requireScope(scope) {
    if (!scope ||
        ![scope.ownerId, scope.businessId, scope.branchId]
            .every(v => typeof v === "string" && UUID.test(v))) {
        fail("NOTIFICATION_SCOPE_REQUIRED");
    }

    return [
        scope.ownerId,
        scope.businessId,
        scope.branchId
    ];
}

function normalizeEmail(value) {
    if (typeof value !== "string") return null;

    const email = value.trim();

    if (!email ||
        email.length > 254 ||
        /[\r\n\s]/.test(email) ||
        !/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
        return null;
    }

    return email;
}

function normalizeProfileText(value, maxLength) {
    if (typeof value !== "string") return null;

    const text = value.trim();

    if (!text ||
        text.length > maxLength ||
        /[\u0000-\u001f\u007f]/.test(text)) {
        return null;
    }

    return text;
}

function projectCustomer(row, scope, customerId) {
    requireScope(scope);

    const profile = row?.profile;
    const identity = profile?.identity;

    if (!row ||
        row.customer_id !== customerId ||
        !identity ||
        identity.customerId !== customerId ||
        identity.businessId !== scope.businessId ||
        identity.branchId !== scope.branchId) {
        fail("NOTIFICATION_CUSTOMER_SCOPE_INVALID");
    }

    if (identity.isActive !== true ||
        identity.isDeleted !== false ||
        profile.internal?.isDeleted) {
        fail("NOTIFICATION_CUSTOMER_INACTIVE");
    }

    return Object.freeze({
        customerId,
        membershipNumber: customerId,
        email: normalizeEmail(profile.basic?.email),
        customerName: normalizeProfileText(
            profile.basic?.fullName, 256
        ),
        mobileNumber: normalizeProfileText(
            profile.basic?.mobileNumber, 32
        )
    });
}

async function readLatestCustomer(client, scope, customerId) {
    const tenant = requireScope(scope);

    if (!client || typeof client.query !== "function") {
        fail("NOTIFICATION_DATABASE_REQUIRED");
    }

    if (typeof customerId !== "string" ||
        !customerId.trim() ||
        customerId.length > 256) {
        fail("NOTIFICATION_CUSTOMER_ID_REQUIRED");
    }

    const authority = await client.query(`
        SELECT
            current_setting(
                'paisarule.owner_id',true
            ) AS owner_id,
            current_setting(
                'paisarule.business_id',true
            ) AS business_id,
            current_setting(
                'paisarule.branch_id',true
            ) AS branch_id,
            r.rolsuper,
            r.rolbypassrls
        FROM pg_roles r
        WHERE r.rolname=current_user
    `);

    const identity = authority.rows[0];

    if (authority.rowCount !== 1 ||
        identity.owner_id !== tenant[0] ||
        identity.business_id !== tenant[1] ||
        identity.branch_id !== tenant[2] ||
        identity.rolsuper !== false ||
        identity.rolbypassrls !== false) {
        fail("NOTIFICATION_DATABASE_SCOPE_INVALID");
    }

    const result = await client.query(`
        SELECT customer_id,profile
        FROM public.paisarule_customers
        WHERE owner_id=$1::uuid
          AND business_id=$2::uuid
          AND branch_id=$3::uuid
          AND customer_id=$4::text
    `, [...tenant, customerId]);

    if (result.rowCount !== 1) {
        fail("NOTIFICATION_CUSTOMER_NOT_FOUND");
    }

    return projectCustomer(
        result.rows[0], scope, customerId
    );
}

function resolveRecipient(customer, preference) {
    if (!preference || preference.enabled !== true) {
        return {allowed:false, reason:"NOTIFICATION_OFF"};
    }

    if (!customer?.email) {
        return {allowed:false, reason:"CUSTOMER_EMAIL_MISSING"};
    }

    if (!preference.consent_at) {
        return {allowed:false, reason:"CONSENT_REQUIRED"};
    }

    if (!preference.email_verified_at ||
        normalizeEmail(preference.verified_email) !== customer.email) {
        return {
            allowed:false,
            reason:"LATEST_EMAIL_VERIFICATION_REQUIRED"
        };
    }

    return {
        allowed:true,
        email:customer.email
    };
}

module.exports = Object.freeze({
    normalizeEmail,
    projectCustomer,
    readLatestCustomer,
    resolveRecipient
});