
import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

export function requireCollectionCloudScope(){

    const scope=
        getPaisaruleVerifiedNumberingScope();

    if(
        !scope ||
        !scope.ownerId ||
        !scope.businessId ||
        !scope.branchId ||
        !scope.binding
    ){

        throw Error(
            "AUTHENTICATED_COLLECTION_SCOPE_REQUIRED"
        );
    }

    return JSON.stringify([

        scope.ownerId,

        scope.businessId,

        scope.branchId,

        scope.binding,

        scope.revision
    ]);
}

export function assertCollectionCloudScope(
    expected:string
){

    if(
        requireCollectionCloudScope()!==expected
    ){

        throw Error(
            "COLLECTION_REFRESH_SCOPE_CHANGED"
        );
    }
}

export function notifyCommittedCollection(){

    window.dispatchEvent(
        new Event("FINORA_LOAN_UPDATED")
    );

    window.dispatchEvent(
        new Event("FINORA_COLLECTION_UPDATED")
    );

    window.dispatchEvent(
        new Event("PAISARULE_COLLECTION_COMMITTED")
    );
}
