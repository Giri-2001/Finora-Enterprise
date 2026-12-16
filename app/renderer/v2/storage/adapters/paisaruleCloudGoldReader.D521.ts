
import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

import type {
    GoldCustodyAllocation,
    GoldStorageSettings
} from "../../types/gold-loan/goldStorage.types";

function check(
    condition:unknown,
    code:string
):asserts condition {

    if(!condition){
        throw Error(code);
    }
}

function object(value:unknown):
    Record<string,unknown>{

    check(
        value!==null &&
        typeof value==="object" &&
        !Array.isArray(value),
        "INVALID_GOLD_OBJECT"
    );

    return value as Record<string,unknown>;
}

function nonempty(value:unknown):
    value is string{

    return typeof value==="string" &&
        value.trim().length>0;
}

function scopeKey():string{

    const scope=
        getPaisaruleVerifiedNumberingScope();

    check(
        scope &&
        scope.ownerId &&
        scope.businessId &&
        scope.branchId &&
        scope.binding,
        "VERIFIED_GOLD_SCOPE_REQUIRED"
    );

    return JSON.stringify([
        scope.ownerId,
        scope.businessId,
        scope.branchId,
        scope.binding,
        scope.revision
    ]);
}

function assertScope(expected:string){

    check(
        scopeKey()===expected,
        "GOLD_CLOUD_SCOPE_CHANGED"
    );
}

async function readGold(
    route:"gold-storage"|"gold-custody",
    section:"GOLD_STORAGE"|"GOLD_CUSTODY",
    expected:string
):Promise<unknown>{

    check(
        window.location.origin===
            "https://paisarule.com",
        "PAISARULE_CLOUD_ORIGIN_REQUIRED"
    );

    assertScope(expected);

    const response=await fetch(
        "/owner/settings/"+route,
        {
            method:"GET",
            credentials:"same-origin",
            cache:"no-store",
            redirect:"error",
            referrerPolicy:"no-referrer",
            signal:AbortSignal.timeout(30000),
            headers:{
                Accept:"application/json"
            }
        }
    );

    assertScope(expected);

    check(
        response.status===200,
        "GOLD_CLOUD_READ_UNAVAILABLE"
    );

    check(
        (response.headers.get("content-type")??"")
            .split(";")[0]
            .trim()
            .toLowerCase()==="application/json",
        "INVALID_GOLD_CLOUD_CONTENT_TYPE"
    );

    const envelope=object(
        await response.json()
    );

    assertScope(expected);

    check(
        envelope.success===true &&
        envelope.section===section,
        "INVALID_GOLD_CLOUD_ENVELOPE"
    );

    return envelope.data;
}

export function validateGoldCustody(
    raw:unknown
):GoldCustodyAllocation[]{

    check(
        Array.isArray(raw),
        "INVALID_GOLD_CUSTODY_ARRAY"
    );

    const seenIds=new Set<string>();
    const activeLoans=new Set<string>();
    const activeSlots=new Set<string>();

    const allocations:GoldCustodyAllocation[]=[];

    for(const value of raw){

        const row=object(value);

        for(const field of [
            "id",
            "loanId",
            "loanNumber",
            "customerId",
            "customerName",
            "allocatedAt",
            "allocatedBy"
        ]){

            check(
                nonempty(row[field]),
                "INVALID_GOLD_CUSTODY_FIELD:"+field
            );
        }

        check(
            typeof row.customerPhone==="string",
            "INVALID_GOLD_CUSTOMER_PHONE"
        );

        check(
            ["OCCUPIED","RELEASED","RELOCATED"]
                .includes(String(row.status)),
            "INVALID_GOLD_CUSTODY_STATUS"
        );

        const id=String(row.id);

        check(
            !seenIds.has(id),
            "DUPLICATE_GOLD_ALLOCATION"
        );

        seenIds.add(id);

        const location=object(row.location);

        const code=object(row.locationCode);

        for(const field of [
            "roomId",
            "lockerId",
            "rackId",
            "bagId",
            "roomName",
            "lockerName",
            "rackName"
        ]){

            check(
                nonempty(location[field]),
                "INVALID_GOLD_LOCATION:"+field
            );
        }

        for(const field of [
            "roomNumber",
            "lockerNumber",
            "rackNumber",
            "bagNumber"
        ]){

            const number=location[field];

            check(
                typeof number==="number" &&
                Number.isSafeInteger(number) &&
                number>0,
                "INVALID_GOLD_LOCATION_NUMBER"
            );
        }

        for(const field of [
            "roomCode",
            "lockerCode",
            "rackCode",
            "bagCode",
            "fullCode"
        ]){

            check(
                nonempty(code[field]),
                "INVALID_GOLD_LOCATION_CODE"
            );
        }

        check(
            Number.isFinite(
                Date.parse(String(row.allocatedAt))
            ),
            "INVALID_GOLD_ALLOCATION_DATE"
        );

        if(row.status==="RELEASED"){

            check(
                nonempty(row.releasedBy) &&
                nonempty(row.releasedAt) &&
                Number.isFinite(Date.parse(row.releasedAt)) &&
                Date.parse(row.releasedAt)>=
                    Date.parse(String(row.allocatedAt)),
                "GOLD_RELEASE_EVIDENCE_REQUIRED"
            );
        }

        if(row.status==="OCCUPIED"){

            const loanId=String(row.loanId);

            const slot=JSON.stringify([
                location.roomId,
                location.lockerId,
                location.rackId,
                location.bagNumber
            ]);

            check(
                !activeLoans.has(loanId),
                "DUPLICATE_ACTIVE_GOLD_LOAN"
            );

            check(
                !activeSlots.has(slot),
                "DUPLICATE_OCCUPIED_GOLD_SLOT"
            );

            activeLoans.add(loanId);
            activeSlots.add(slot);
        }

        allocations.push(
            structuredClone(row) as unknown as GoldCustodyAllocation
        );
    }

    return allocations;
}

export async function readCloudGoldCustody():
    Promise<GoldCustodyAllocation[]>{

    const expected=scopeKey();

    const raw=await readGold(
        "gold-custody",
        "GOLD_CUSTODY",
        expected
    );

    const result=validateGoldCustody(raw);

    assertScope(expected);

    return result;
}

export async function readCloudGoldSettings():
    Promise<{
        settings:GoldStorageSettings|null;
        revision:string|null;
    }>{

    const expected=scopeKey();

    const raw=object(await readGold(
        "gold-storage",
        "GOLD_STORAGE",
        expected
    ));

    if(raw.settings===null){

        check(
            raw.revision===null,
            "INVALID_EMPTY_GOLD_CONFIGURATION"
        );

        assertScope(expected);

        return {
            settings:null,
            revision:null
        };
    }

    const settings=object(raw.settings);

    check(
        typeof raw.revision==="string" &&
        /^[1-9][0-9]{0,18}$/.test(raw.revision) &&
        BigInt(raw.revision)<=9223372036854775807n &&
        Array.isArray(settings.rooms) &&
        Array.isArray(settings.lockers) &&
        Array.isArray(settings.racks) &&
        nonempty(settings.updatedAt) &&
        nonempty(settings.updatedBy),
        "INVALID_GOLD_CONFIGURATION"
    );

    assertScope(expected);

    return {
        settings:structuredClone(settings) as unknown as GoldStorageSettings,
        revision:raw.revision
    };
}
