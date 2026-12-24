import {
 isNativeCustomerPlatform,
 readNativeCustomerOwnerSession,
 readNativeCustomerPhoto,
 subscribeNativeCustomerSession
} from "../../../../../storage/adapters/paisaruleCloudCustomerTransport.D521";

import {
 getBusinessContext
} from "../../../../../services/business/businessContextService";

import {
 storageManager
} from "../../../../../storage/storageManager";

/* ===========================================================
   FINORA ENTERPRISE OS™

   CUSTOMER PAGINATION HOOK™

   RESPONSIBILITY:
   - Paginate Customer Office records
   - Use Responsive Engine for cards-per-page
   - Reset pagination when responsive capacity changes
   - Reset pagination when filtered dataset changes
   - Keep pagination logic separate from presentation
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useEffect,
  useMemo,
  useState,
} from "react";


import type {
  OfficeCustomer,
} from "../../CustomerOffice/types";


import paginateCustomers
  from "../selectors/paginateCustomers";


import {
  getCustomerCardsPerPage,
} from "../../../../../utils/responsive";


import useResponsive
  from "../../../../../utils/responsive/useResponsive";


/* ===========================================================
   HOOK
=========================================================== */

export default function useCustomerPagination(
  customers: OfficeCustomer[],
) {


  /* =========================================================
     STATE
  ========================================================= */

  const [
    currentPage,
    setCurrentPage,
  ] = useState(1);


  /* =========================================================
     RESPONSIVE ENGINE
  ========================================================= */

  const responsive =
    useResponsive();


  const customersPerPage =
    getCustomerCardsPerPage(
      responsive.width,
    );


  /* =========================================================
     TOTAL PAGES
  ========================================================= */

  const totalPages =
    Math.max(
      1,
      Math.ceil(
        customers.length /
        customersPerPage,
      ),
    );


  /* =========================================================
     RESPONSIVE RESET
     
     When the viewport changes and the number of customer
     cards per page changes, return to the first page.
  ========================================================= */

  useEffect(() => {

    setCurrentPage(1);

  }, [
    customersPerPage,
  ]);


  /* =========================================================
     DATASET RESET
     
     Search/filter changes can reduce the available dataset.
     
     Example:
     Page 3 → search → only 1 page remains.
     
     Customer Office must return to page 1 instead of showing
     an empty page.
  ========================================================= */

  useEffect(() => {

    setCurrentPage(1);

  }, [
    customers.length,
  ]);


  /* =========================================================
     PAGINATED CUSTOMERS
  ========================================================= */

  const paginatedCustomers =
    useMemo(() => {

      return paginateCustomers(
        customers,
        currentPage,
        customersPerPage,
      );

    }, [
      customers,
      currentPage,
      customersPerPage,
    ]);


  /* =========================================================
     NEXT PAGE
  ========================================================= */

  // TASK3 R22B: temporary private photos for the current page.

  const nativePhotoMode=isNativeCustomerPlatform();

  function photoScopeKey():string {

    const scope=getBusinessContext();

    return JSON.stringify([
      scope?.ownerId??"",
      scope?.businessId??"",
      scope?.branchId??""
    ]);
  }

  const nativeRevision=nativePhotoMode
    ?storageManager.getLifecycleRevision():-1;

  const ownerScopeKey=nativePhotoMode
    ?photoScopeKey():"";

  const pagePhotoKey=nativePhotoMode
    ?JSON.stringify([
        nativeRevision,
        ownerScopeKey,
        paginatedCustomers.map(customer=>[
          customer.id,customer.photo??""
        ])
      ])
    :"";

  const [nativePhotos,setNativePhotos]=useState<{
    key:string;
    urls:Map<string,string>;
  }>({
    key:"",
    urls:new Map()
  });

  useEffect(()=>{

    if(!nativePhotoMode)return;

    let live=true;

    let unsubscribe:(()=>void)|undefined;

    const urls=new Map<string,string>();

    const active=()=>(
      live &&
      storageManager.isInitialized() &&
      storageManager.getLifecycleRevision()===nativeRevision &&
      photoScopeKey()===ownerScopeKey
    );

    function releasePhotos(){

      for(const url of urls.values()){
        URL.revokeObjectURL(url);
      }

      urls.clear();
    }

    setNativePhotos({
      key:pagePhotoKey,
      urls:new Map()
    });

    void(async()=>{

      try{

        const session=await readNativeCustomerOwnerSession();

        if(!active()||
           JSON.stringify([
             session.ownerId,
             session.businessId,
             session.branchId
           ])!==ownerScopeKey)
          return;

        unsubscribe=subscribeNativeCustomerSession(raw=>{

          if(!raw||typeof raw!=="object")return;

          const event=raw as Record<string,unknown>;

          if(event.binding!==session.binding||
             !["SESSION_REVOKED","SESSION_REVALIDATION_REQUIRED"]
               .includes(String(event.status)))
            return;

          live=false;

          releasePhotos();

          setNativePhotos({
            key:pagePhotoKey,
            urls:new Map()
          });
        });

        let nextNativePhotoIndex = 0;

const loadNativePhotoWorker = async () => {
    while (active()) {
        const index = nextNativePhotoIndex++;

        if (index >= paginatedCustomers.length) return;

        const customer = paginatedCustomers[index];


          if(!active())return;
          if(!customer.photo)continue;

          try{

            const blob=await readNativeCustomerPhoto(
              customer.photo,
              session,
              active
            );

            if(!active())return;

            const url=URL.createObjectURL(blob);

            urls.set(customer.id,url);

            setNativePhotos({
              key:pagePhotoKey,
              urls:new Map(urls)
            });

          }catch{

            if(!active())return;
          }
        
    }
};

await Promise.all(
    Array.from(
        { length: Math.min(3, paginatedCustomers.length) },
        () => loadNativePhotoWorker()
    )
);

      }catch{

        // Keep existing Customer Card photo fallback.
      }
    })();

    return ()=>{

      live=false;

      unsubscribe?.();

      releasePhotos();
    };

  },[
    nativePhotoMode,
    nativeRevision,
    ownerScopeKey,
    pagePhotoKey
  ]);

  const displayCustomers=useMemo(()=>{

    if(!nativePhotoMode)return paginatedCustomers;

    return paginatedCustomers.map(customer=>({

      ...customer,

      photo:nativePhotos.key===pagePhotoKey
        ?nativePhotos.urls.get(customer.id)
        :undefined
    }));

  },[
    paginatedCustomers,
    nativePhotoMode,
    nativePhotos,
    pagePhotoKey
  ]);

  function nextPage() {

    setCurrentPage((page) =>
      Math.min(
        page + 1,
        totalPages,
      ),
    );

  }


  /* =========================================================
     PREVIOUS PAGE
  ========================================================= */

  function previousPage() {

    setCurrentPage((page) =>
      Math.max(
        page - 1,
        1,
      ),
    );

  }


  /* =========================================================
     RESET PAGE
  ========================================================= */

  /* =========================================================
     GO TO PAGE

     Direct page navigation authority.

     Only valid whole-number pages inside the authoritative
     1..totalPages range are accepted.
  ========================================================= */

  function goToPage(
    page: number,
  ) {

    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > totalPages
    ) {
      return;
    }

    setCurrentPage(page);

  }

  function resetPage() {

    setCurrentPage(1);

  }


  /* =========================================================
     EXPORT
  ========================================================= */

  return {

    currentPage,

    totalPages,

    paginatedCustomers: displayCustomers,

    nextPage,

    previousPage,

    goToPage,

    resetPage,

    customersPerPage,

  };

}


/* ===========================================================
   END
=========================================================== */