
import {
    createVerifiedCollectionTransport
} from "./paisaruleCloudCollectionTransport.D521";

import {
    getPaisaruleVerifiedNumberingScope
} from "../../services/business/businessContextService";

type CollectionData=Record<string,unknown>;

type ListResult={
    httpStatus:number;
    data:Record<string,unknown>;
};

type ReaderDependencies={

    getScopeKey():string;

    list(
        input:{page:number;pageSize:number}
    ):Promise<ListResult>;
};

function check(
    value:unknown,
    message:string
):asserts value{

    if(!value){
        throw Error(message);
    }
}

export function createCloudCollectionReader(
    dependencies:ReaderDependencies
){

    return async function readAll():

        Promise<CollectionData[]>{

        const scope=dependencies.getScopeKey();

        const pageSize=25;
        const maxPages=400;

        const records:CollectionData[]=[];

        const seen=new Set<string>();

        let expectedTotal:number|null=null;

        for(let page=1;page<=maxPages;page++){

            check(
                dependencies.getScopeKey()===scope,
                "COLLECTION_READ_SCOPE_CHANGED"
            );

            const result=await dependencies.list({
                page,pageSize
            });

            check(
                dependencies.getScopeKey()===scope,
                "COLLECTION_READ_SCOPE_CHANGED"
            );

            check(
                result.httpStatus===200 &&
                result.data.success===true,
                "CLOUD_COLLECTION_LIST_UNAVAILABLE"
            );

            const total=result.data.total;

            check(
                typeof total==="number" &&
                Number.isSafeInteger(total) &&
                total>=0 &&
                total<=pageSize*maxPages,
                "COLLECTION_LIST_TOTAL_INVALID"
            );

            if(expectedTotal===null){

                expectedTotal=total;
            }

            check(
                total===expectedTotal &&
                result.data.page===page &&
                result.data.pageSize===pageSize &&
                Array.isArray(result.data.collections),
                "COLLECTION_LIST_CHANGED_REFRESH_REQUIRED"
            );

            const rows=result.data.collections;

            check(
                rows.length===Math.min(
                    pageSize,
                    Math.max(
                        0,
                        total-(page-1)*pageSize
                    )
                ),
                "COLLECTION_PAGE_COUNT_MISMATCH"
            );

            for(const value of rows){

                check(
                    value &&
                    typeof value==="object" &&
                    !Array.isArray(value),
                    "COLLECTION_RECORD_INVALID"
                );

                const row=value as CollectionData;

                check(
                    typeof row.id==="string" &&
                    row.id.length>0 &&
                    !seen.has(row.id),
                    "COLLECTION_LIST_DUPLICATE_ID"
                );

                seen.add(row.id);

                records.push(row);
            }

            if(records.length===expectedTotal){

                check(
                    dependencies.getScopeKey()===scope,
                    "COLLECTION_READ_SCOPE_CHANGED"
                );

                return records;
            }
        }

        throw Error(
            "COLLECTION_LIST_INCOMPLETE"
        );
    };
}

export async function readCloudCollections(){

    const transport=
        createVerifiedCollectionTransport();

    return createCloudCollectionReader({

        getScopeKey(){

            const scope=
                getPaisaruleVerifiedNumberingScope();

            check(
                scope,
                "AUTHENTICATED_COLLECTION_SCOPE_REQUIRED"
            );

            return JSON.stringify([
                scope.ownerId,
                scope.businessId,
                scope.branchId,
                scope.binding,
                scope.revision
            ]);
        },

        list:input=>transport.list(input)

    })();
}
