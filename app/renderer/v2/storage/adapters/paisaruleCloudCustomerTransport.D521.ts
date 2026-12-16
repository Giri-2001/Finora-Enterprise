// PAISARULE D521 TASK6 R13 A
// Transport for the existing Customer Storage Adapter.
// No new Customer models or business calculations.
// No LOCAL or USB fallback.

const ORIGIN = "https://paisarule.com";

const SESSION = "/owner/auth/session";

const CUSTOMERS = "/owner/storage/customers/read";

type CloudOwnerScope = Readonly<{
    ownerId: string;
    businessId: string;
    branchId: string;
    binding: string;
}>;

type CloudCustomerQuery = {
    id?: string;
};

function validUuid(value: unknown): value is string {

    return typeof value === "string" &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

function assertOrigin(): void {

    if (
        typeof window === "undefined" ||
        window.location.origin !== ORIGIN
    ) {
        throw new Error(
            "CLOUD_ORIGIN_NOT_AUTHORIZED"
        );
    }
}

async function request(

    path: string,

    headers: Record<string, string>

): Promise<unknown> {

    assertOrigin();

    const controller = new AbortController();

    const timer = setTimeout(

        () => controller.abort(),

        15000

    );

    try {

        const response = await fetch(path, {

            method: "GET",

            credentials: "same-origin",

            cache: "no-store",

            redirect: "error",

            referrerPolicy: "no-referrer",

            signal: controller.signal,

            headers: {

                Accept: "application/json",

                ...headers

            }
        });

        if (response.status === 401 ||
            response.status === 409) {

            throw new Error(
                "CLOUD_SESSION_INVALID"
            );
        }

        if (!response.ok) {

            throw new Error(
                "CLOUD_STORAGE_UNAVAILABLE"
            );
        }

        if (

            !/^application\/json(?:;|$)/i.test(

                response.headers.get(
                    "content-type"
                ) ?? ""

            )

        ) {

            throw new Error(
                "INVALID_CLOUD_RESPONSE"
            );
        }

        return await response.json();

    } finally {

        clearTimeout(timer);
    }
}

function object(

    value: unknown

): Record<string, unknown> {

    if (

        value === null ||

        typeof value !== "object" ||

        Array.isArray(value)

    ) {

        throw new Error(
            "INVALID_CLOUD_RESPONSE"
        );
    }

    return value as Record<string, unknown>;
}

export async function readVerifiedCloudOwnerSession(
    expected: CloudOwnerScope
): Promise<Record<string, unknown>> {

    const session = object(

        await request(SESSION, {

            "X-Paisarule-Browser-Session": "1"

        })
    );

    if (

        session.success !== true ||

        session.role !== "OWNER" ||

        session.status !== "OWNER_SESSION_VALID" ||

        !validUuid(session.ownerId) ||

        !validUuid(session.branchId) ||

        !validUuid(session.businessId) ||

        session.businessId !== expected.businessId ||

        session.ownerId !== expected.ownerId ||

        session.branchId !== expected.branchId ||

        session.binding !== expected.binding ||

        !/^[a-f0-9]{64}$/.test(expected.binding)

    ) {

        throw new Error(
            "CLOUD_SESSION_SCOPE_CHANGED"
        );
    }

    if (

        typeof session.databaseNow !== "string" ||

        typeof session.expiresAt !== "string" ||

        !Number.isFinite(

            Date.parse(session.databaseNow)

        ) ||

        !Number.isFinite(

            Date.parse(session.expiresAt)

        ) ||

        Date.parse(session.expiresAt) <=
        Date.parse(session.databaseNow)
    ) {
        throw new Error("CLOUD_SESSION_INVALID");
    }

    return session;
}

export async function verifyCloudCustomerSession(
    expected: CloudOwnerScope
): Promise<void> {
    await readVerifiedCloudOwnerSession(expected);
}

// PAISARULE_R88H14R8A
// Activation readiness only.
// Never hydrate all Customers during login.

export async function probeCloudCustomerReadiness(
    scope: CloudOwnerScope
): Promise<void> {

    await verifyCloudCustomerSession(scope);

    const parameters = new URLSearchParams({
        limit: "1",
        offset: "0"
    });

    const result = object(
        await request(
            CUSTOMERS + "?" + parameters.toString(),
            {
                "X-Paisarule-Session-Binding":
                    scope.binding
            }
        )
    );

    if (
        result.success !== true ||
        !Array.isArray(result.data) ||
        result.data.length > 1
    ) {
        throw new Error(
            "INVALID_CUSTOMER_READINESS_RESULT"
        );
    }

    for (const raw of result.data) {

        const record = object(raw);

        if (
            typeof record.id !== "string" ||
            record.id.length === 0 ||
            record.entity !== "CUSTOMER"
        ) {
            throw new Error(
                "INVALID_CUSTOMER_READINESS_RECORD"
            );
        }
    }

    await verifyCloudCustomerSession(scope);
}

export async function readCloudCustomers<T>(

    scope: CloudOwnerScope,

    query: CloudCustomerQuery = {}

): Promise<T[]> {

    await verifyCloudCustomerSession(scope);

    const records: T[] = [];

    const seen = new Set<string>();

    const pageSize = 100;

    let offset = 0;

    for (;;) {

        if (offset > 1000000) {

            throw new Error(
                "CLOUD_CUSTOMER_LIMIT_EXCEEDED"
            );
        }

        const parameters = new URLSearchParams({

            limit: String(pageSize),

            offset: String(offset)

        });

        if (query.id !== undefined) {

            parameters.set(
                "id",
                query.id
            );
        }

        const result = object(

            await request(

                CUSTOMERS + "?" +
                    parameters.toString(),

                {

                    "X-Paisarule-Session-Binding":
                        scope.binding

                }
            )
        );

        if (

            result.success !== true ||

            !Array.isArray(result.data) ||

            result.data.length > pageSize

        ) {

            throw new Error(
                "INVALID_CUSTOMER_STORAGE_RESULT"
            );
        }

        for (const raw of result.data) {

            const record = object(raw);

            if (

                typeof record.id !== "string" ||

                record.id.length === 0 ||

                record.entity !== "CUSTOMER" ||

                seen.has(record.id) ||

                (

                    query.id !== undefined &&

                    record.id !== query.id

                )

            ) {

                throw new Error(
                    "INVALID_CUSTOMER_RECORD"
                );
            }

            seen.add(record.id);

            records.push(raw as T);
        }

        if (result.data.length < pageSize) {

            break;
        }

        offset += result.data.length;
    }

    await verifyCloudCustomerSession(scope);

    return records;
}