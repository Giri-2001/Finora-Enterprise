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

// TASK3 R13: no arbitrary native fetch, only the two fixed read operations.
type NativeCustomerWindow = Window & {
    paisaruleNativeReception?: { validate(): Promise<unknown> };
    paisaruleNativeCustomers?: { read(query: {limit:number;offset:number;id?:string}, binding:string): Promise<unknown> };
    paisaruleNativeAuth?: { onSessionEvent(callback:(event:unknown)=>void): ()=>void };
};

export function isNativeCustomerPlatform(): boolean {
    if (typeof window === "undefined" || window.top !== window ||
        !window.isSecureContext || window.location.port !== "") return false;
    return (window.location.protocol === "paisarule-app:" && window.location.hostname === "app") ||
        window.location.origin === "https://localhost";
}

function nativeCustomerWindow(): NativeCustomerWindow {
    if (!isNativeCustomerPlatform()) throw Error("NATIVE_CUSTOMER_PLATFORM_REQUIRED");
    return window as NativeCustomerWindow;
}

function noPrivateFields(value: Record<string,unknown>): boolean {
    return !["sessionToken","bearerToken","authorizationToken","authorization","password","cookie"].some(key=>key in value);
}

export function subscribeNativeCustomerSession(callback:(event:unknown)=>void): ()=>void {
    const current = nativeCustomerWindow();
    const bridge = current.paisaruleNativeAuth;
    if (!bridge || typeof bridge.onSessionEvent !== "function") throw Error("NATIVE_CUSTOMER_EVENTS_UNAVAILABLE");
    return bridge.onSessionEvent(callback);
}

type NativeCustomerSessionResult =
    Record<string,unknown> & CloudOwnerScope;

let nativeCustomerSessionFlight: {
    bridge: unknown;
    promise: Promise<NativeCustomerSessionResult>;
} | null = null;

export async function readNativeCustomerOwnerSession(): Promise<NativeCustomerSessionResult> {
    const current = nativeCustomerWindow();
    const bridge = current.paisaruleNativeReception;

    if (!bridge || typeof bridge.validate !== "function") {
        throw Error("NATIVE_CUSTOMER_SESSION_UNAVAILABLE");
    }

    if (
        nativeCustomerSessionFlight &&
        nativeCustomerSessionFlight.bridge === bridge
    ) {
        const session = await nativeCustomerSessionFlight.promise;

        if (
            nativeCustomerWindow() !== current ||
            current.paisaruleNativeReception !== bridge
        ) {
            throw Error("CLOUD_SESSION_SCOPE_CHANGED");
        }

        return {...session};
    }

    const promise = readNativeCustomerOwnerSessionVerified();

    const flight = {bridge,promise};

    nativeCustomerSessionFlight = flight;

    try {
        const session = await promise;

        if (
            nativeCustomerWindow() !== current ||
            current.paisaruleNativeReception !== bridge
        ) {
            throw Error("CLOUD_SESSION_SCOPE_CHANGED");
        }

        return {...session};
    } finally {
        if (nativeCustomerSessionFlight === flight) {
            nativeCustomerSessionFlight = null;
        }
    }
}

async function readNativeCustomerOwnerSessionVerified(): Promise<NativeCustomerSessionResult> {
    const current = nativeCustomerWindow();
    const bridge = current.paisaruleNativeReception;
    if (!bridge || typeof bridge.validate !== "function") throw Error("NATIVE_CUSTOMER_SESSION_UNAVAILABLE");
    let session = object(await bridge.validate());
    for (const delay of [150,300,600,1000]) {
        if (!(session.success === false && ((session.httpStatus === 503 && session.status === "SESSION_UNAVAILABLE") || session.status === "REQUEST_IN_PROGRESS"))) break;
        await new Promise<void>(resolve=>setTimeout(resolve,delay));
        if (nativeCustomerWindow() !== current || current.paisaruleNativeReception !== bridge) throw Error("CLOUD_SESSION_SCOPE_CHANGED");
        session = object(await bridge.validate());
    }
    if (nativeCustomerWindow() !== current || current.paisaruleNativeReception !== bridge ||
        session.success !== true || session.httpStatus !== 200 || session.role !== "OWNER" ||
        session.status !== "OWNER_SESSION_VALID" || !noPrivateFields(session) ||
        !validUuid(session.ownerId) || !validUuid(session.businessId) || !validUuid(session.branchId) ||
        typeof session.binding !== "string" || !/^[a-f0-9]{64}$/.test(session.binding) ||
        typeof session.databaseNow !== "string" || typeof session.expiresAt !== "string" ||
        !Number.isFinite(Date.parse(session.databaseNow)) || !Number.isFinite(Date.parse(session.expiresAt)) ||
        Date.parse(session.expiresAt) <= Date.parse(session.databaseNow)) throw Error("CLOUD_SESSION_INVALID");
    return {...session,ownerId:session.ownerId,businessId:session.businessId,branchId:session.branchId,binding:session.binding} as Record<string,unknown> & CloudOwnerScope;
}

async function requestNativeCustomer(path:string, headers:Record<string,string>): Promise<unknown> {
    if (path === SESSION) return readNativeCustomerOwnerSession();
    if (!path.startsWith(CUSTOMERS+"?")) throw Error("NATIVE_CUSTOMER_ROUTE_DENIED");
    const current = nativeCustomerWindow();
    const bridge = current.paisaruleNativeCustomers;
    const binding = headers["X-Paisarule-Session-Binding"];
    if (!bridge || typeof bridge.read !== "function" || !/^[a-f0-9]{64}$/.test(binding ?? "")) throw Error("NATIVE_CUSTOMER_READ_UNAVAILABLE");
    const params = new URLSearchParams(path.slice(CUSTOMERS.length+1));
    const keys = Array.from(params.keys());
    if (!keys.every(key=>["limit","offset","id"].includes(key)) || new Set(keys).size !== keys.length ||
        !/^\d{1,7}$/.test(params.get("limit") ?? "") || !/^\d{1,7}$/.test(params.get("offset") ?? "")) throw Error("INVALID_CUSTOMER_QUERY");
    const limit = Number(params.get("limit")), offset = Number(params.get("offset")), id = params.get("id");
    if (limit < 1 || limit > 100 || offset < 0 || offset > 1000000 ||
        (id !== null && !/^PAISA-CUS-(?!000000$)[0-9]{6}$/.test(id))) throw Error("INVALID_CUSTOMER_QUERY");
    const query = {limit,offset,...(id === null ? {} : {id})};
    let result = object(await bridge.read(query,binding));
    for (const delay of [150,300,600,1000]) {
        const error = result.body && typeof result.body === "object" ? object(result.body) : {};
        if (!(result.status === "REQUEST_IN_PROGRESS" || (result.httpStatus === 409 && (error.error === "REQUEST_IN_PROGRESS" || error.errorCode === "REQUEST_IN_PROGRESS")))) break;
        await new Promise<void>(resolve=>setTimeout(resolve,delay));
        if (nativeCustomerWindow() !== current || current.paisaruleNativeCustomers !== bridge) throw Error("CLOUD_SESSION_SCOPE_CHANGED");
        result = object(await bridge.read(query,binding));
    }
    if (nativeCustomerWindow() !== current || current.paisaruleNativeCustomers !== bridge) throw Error("CLOUD_SESSION_SCOPE_CHANGED");
    if (result.httpStatus === 401 || result.status === "SESSION_INVALID") throw Error("CLOUD_SESSION_INVALID");
    if (result.httpStatus !== 200) throw Error("CLOUD_STORAGE_UNAVAILABLE");
    const body = object(result.body);
    if (body.success !== true || !Array.isArray(body.data) || !noPrivateFields(body)) throw Error("INVALID_CLOUD_RESPONSE");
    return body;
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

    if (isNativeCustomerPlatform()) return requestNativeCustomer(path,headers);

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

    query: CloudCustomerQuery = {},
    onActiveCustomerCount?: (count: number | undefined) => void

): Promise<T[]> {

    await verifyCloudCustomerSession(scope);

    const records: T[] = [];

    const seen = new Set<string>();

    const pageSize = 100;

    // Authoritative count from the existing scoped list response.
    let activeCustomerCount: number | undefined;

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

        if (offset === 0 && query.id === undefined) {
            const count = result.activeCustomerCount;

            activeCustomerCount =
                typeof count === "number" &&
                Number.isSafeInteger(count) &&
                count >= 0
                    ? count
                    : undefined;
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

    onActiveCustomerCount?.(activeCustomerCount);

    return records;
}

// TASK3 R21: original private photo bytes, requested on demand.

type NativePhotoBridge = {
    readPhoto(mediaId:string,binding:string):Promise<unknown>
};

type NativePhotoWindow = NativeCustomerWindow & {

    paisaruleNativeCustomers?:
        NativeCustomerWindow["paisaruleNativeCustomers"] & NativePhotoBridge;

    paisaruleNativeCustomerPhotos?:NativePhotoBridge;
};

const NATIVE_PHOTO_REFERENCE =
    /^\/owner\/storage\/customers\/media\/original\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const NATIVE_PHOTO_MAX=16*1024*1024;

let nativePhotoQueue:Promise<void>=Promise.resolve();

function nativePhotoBridge(current:NativePhotoWindow):NativePhotoBridge {

    const bridge=current.location.origin==="https://localhost"
        ? current.paisaruleNativeCustomerPhotos
        : current.paisaruleNativeCustomers;

    if(!bridge||typeof bridge.readPhoto!=="function")
        throw Error("NATIVE_PHOTO_BRIDGE_UNAVAILABLE");

    return bridge;
}

function nativePhotoMime(bytes:Uint8Array):string|null {

    const match=(offset:number,values:number[])=>
        values.every((value,index)=>bytes[offset+index]===value);

    if(match(0,[255,216,255]))return "image/jpeg";

    if(match(0,[137,80,78,71,13,10,26,10]))return "image/png";

    if(match(0,[82,73,70,70])&&match(8,[87,69,66,80]))
        return "image/webp";

    if(match(0,[71,73,70,56,55,97])||
       match(0,[71,73,70,56,57,97]))
        return "image/gif";

    if(match(4,[102,116,121,112])&&
       (match(8,[97,118,105,102])||
        match(8,[97,118,105,115])))
        return "image/avif";

    return null;
}

export function readNativeCustomerPhoto(
    reference:string,
    scope:CloudOwnerScope,
    isCurrent:()=>boolean
):Promise<Blob> {

    const task=async():Promise<Blob>=>{

        const match=NATIVE_PHOTO_REFERENCE.exec(reference);

        if(!match)throw Error("INVALID_NATIVE_PHOTO_REFERENCE");

        if(!isCurrent())throw Error("NATIVE_PHOTO_CONTEXT_CHANGED");

        const current=nativeCustomerWindow() as NativePhotoWindow;

        const bridge=nativePhotoBridge(current);

        const check=()=>{

            if(!isCurrent()||
               nativeCustomerWindow()!==current||
               nativePhotoBridge(current)!==bridge)
                throw Error("NATIVE_PHOTO_CONTEXT_CHANGED");
        };

        await readVerifiedCloudOwnerSession(scope);

        check();

        let result=object(
            await bridge.readPhoto(match[1],scope.binding)
        );

        for(const delay of [150,300,600,1000]){

            const body=result.body&&typeof result.body==="object"
                ?object(result.body):{};

            if(result.status!=="REQUEST_IN_PROGRESS"&&
               !(result.httpStatus===409&&
                 (body.error==="REQUEST_IN_PROGRESS"||
                  body.errorCode==="REQUEST_IN_PROGRESS")))
                break;

            await new Promise<void>(
                resolve=>setTimeout(resolve,delay)
            );

            check();

            result=object(
                await bridge.readPhoto(match[1],scope.binding)
            );
        }

        check();

        if(result.httpStatus===401||result.status==="SESSION_INVALID")
            throw Error("CLOUD_SESSION_INVALID");

        if(result.httpStatus!==200)
            throw Error("NATIVE_PHOTO_UNAVAILABLE");

        const body=object(result.body);

        if(!noPrivateFields(body)||
           !noPrivateFields(result)||
           body.success!==true||
           body.mediaId!==match[1]||
           typeof body.mimeType!=="string"||
           typeof body.base64!=="string"||
           body.base64.length<4||
           body.base64.length>Math.ceil(NATIVE_PHOTO_MAX/3)*4||
           body.base64.length%4!==0||
           !/^[A-Za-z0-9+/]*={0,2}$/.test(body.base64))
            throw Error("INVALID_NATIVE_PHOTO_RESPONSE");

        const binary=atob(body.base64);

        if(binary.length<1||binary.length>NATIVE_PHOTO_MAX)
            throw Error("INVALID_NATIVE_PHOTO_SIZE");

        const bytes=new Uint8Array(binary.length);

        for(let i=0;i<binary.length;i++)
            bytes[i]=binary.charCodeAt(i);

        const mime=nativePhotoMime(bytes);

        if(!mime||mime!==body.mimeType)
            throw Error("INVALID_NATIVE_PHOTO_FORMAT");

        check();

        return new Blob([bytes],{type:mime});
    };

    const result=nativePhotoQueue.then(task);

    nativePhotoQueue=result.then(()=>{},()=>{});

    return result;
}


// TASK3 R37N7D: authoritative branch-wide active Customer count.
// Reuse the existing authenticated Customer read route.
// Never derive the count from paginated Customer records.

export async function readCloudActiveCustomerCount(
    scope: CloudOwnerScope
): Promise<number> {

    await verifyCloudCustomerSession(scope);

    const parameters = new URLSearchParams({
        limit: "1",
        offset: "0"
    });

    const result = object(
        await request(
            CUSTOMERS + "?" + parameters.toString(),
            {
                "X-Paisarule-Session-Binding": scope.binding
            }
        )
    );

    if (
        result.success !== true ||
        !Array.isArray(result.data) ||
        result.data.length > 1 ||
        !noPrivateFields(result)
    ) {
        throw Error("INVALID_ACTIVE_CUSTOMER_RESPONSE");
    }

    for (const raw of result.data) {

        const record = object(raw);

        if (
            typeof record.id !== "string" ||
            record.id.length === 0 ||
            record.entity !== "CUSTOMER"
        ) {
            throw Error("INVALID_ACTIVE_CUSTOMER_RECORD");
        }
    }

    const count = result.activeCustomerCount;

    if (
        typeof count !== "number" ||
        !Number.isSafeInteger(count) ||
        count < 0
    ) {
        throw Error("ACTIVE_CUSTOMER_COUNT_UNAVAILABLE");
    }

    await verifyCloudCustomerSession(scope);

    return count;
}
