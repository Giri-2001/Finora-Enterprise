
import {
    readCloudGoldCustody
} from "./paisaruleCloudGoldReader.D521";

import {
    requireCollectionCloudScope,
    assertCollectionCloudScope
} from "./paisaruleCollectionRefresh.D521";

import type {
    GoldCustodyAllocation,
    GoldStorageSearchResult,
    GoldStorageReleaseRequest
} from "../../types/gold-loan/goldStorage.types";

export function projectActiveGoldCustody(
    allocations:GoldCustodyAllocation[]
):Map<string,GoldStorageSearchResult>{

    const result=
        new Map<string,GoldStorageSearchResult>();

    for(const row of allocations){

        if(row.status!=="OCCUPIED"){
            continue;
        }

        if(result.has(row.loanId)){

            throw Error(
                "DUPLICATE_ACTIVE_GOLD_CUSTODY"
            );
        }

        result.set(row.loanId,{

            allocationId:row.id,

            loanId:row.loanId,

            loanNumber:row.loanNumber,

            customerId:row.customerId,

            customerName:row.customerName,

            customerPhone:row.customerPhone,

            location:structuredClone(
                row.location
            ),

            locationCode:structuredClone(
                row.locationCode
            ),

            custodyStatus:row.status
        });
    }

    return result;
}

export async function loadCloudGoldStudioCustody(){

    const expected=
        requireCollectionCloudScope();

    const allocations=
        await readCloudGoldCustody();

    assertCollectionCloudScope(expected);

    const active=
        projectActiveGoldCustody(allocations);

    const historicalLoanIds=new Set(
        allocations.map(row=>row.loanId)
    );

    assertCollectionCloudScope(expected);

    return {
        active,
        historicalLoanIds
    };
}

// Temporary fail-closed boundary.
// Never execute legacy USB or LOCAL release.

export async function releaseCloudGoldFromStudio(
    _request:GoldStorageReleaseRequest
):Promise<{
    success:false;
    error:string;
    allocation?:GoldCustodyAllocation;
}>{

    return {
        success:false,
        error:
            "Cloud Gold Release is not available. "+
            "No custody record was changed."
    };
}
