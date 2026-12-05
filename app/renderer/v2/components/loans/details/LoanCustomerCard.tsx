/* ===========================================================
   FINORA ENTERPRISE OS™

   LOAN CUSTOMER CARD™

   CUSTOMER SELECTION + IDENTITY

   Module  : Loan Studio
   Layer   : Loan Details
   Version : 2.2
   Status  : Production

   RESPONSIBILITY:

   - Customer selection
   - Customer search
   - Customer ID display
   - Customer phone display
   - Existing customer photo display
   - Automatic photo change when customer changes

   IMPORTANT:

   - No photo upload
   - No photo capture
   - No photo persistence
   - Existing CustomerProfile photo only
   - Existing dropdown behavior preserved
   - Customer ID + Phone displayed as compact inline rows
   - FINORA default identity shown when customer has no photo
=========================================================== */


/* ===========================================================
   IMPORTS
=========================================================== */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  cardStyle,
  detailStyle,
  searchInputStyle,
  selectorButtonStyle,
  selectorButtonTextStyle,
  selectorArrowStyle,
  dropdownStyle,
  customerOptionStyle,
  customerOptionActiveStyle,
  customerOptionHoverStyle,
  customerOptionNameStyle,
  customerOptionMetaStyle,
  emptyStateStyle,
} from "./LoanCustomerCard.styles";

import finoraLogo
  from "../../../app/assets/paisarule_official_brand.png?url";


/* ===========================================================
   TYPES
=========================================================== */

function LoanCustomerPhotoFallback({

  photo,
  customerId,
  customerName,
  renderPhoto,
  renderBrand,

}: {

  photo?: string;
  customerId?: string;
  customerName?: string;

  renderPhoto: (
    onError: () => void
  ) => import("react").ReactNode;

  renderBrand: () => import("react").ReactNode;

}) {

  const [failed, setFailed] = useState(false);

  if (!photo || failed) {
    return <>{renderBrand()}</>;
  }

  return <>{renderPhoto(() => setFailed(true))}</>;
}

export interface LoanCustomerOption {

  customerId: string;

  customerName: string;

  phoneNumber?: string;

  /* Existing saved customer photo */
  photo?: string;

}

// PAISARULE B03: UI presentation only.
// Original ID remains authoritative for lookup and selection.
function displayPaisaruleCustomerId(customerId: string): string {
  return customerId.replace(
    /^FIN-CUS-(\d{6})$/i,
    "PAISA-CUS-$1",
  );
}



interface LoanCustomerCardProps {

  customerName?: string;

  customerId?: string;

  phoneNumber?: string;

  /* Existing saved photo of selected customer */
  photo?: string;

  customers?: LoanCustomerOption[];

  onCustomerSelect?: (
    customer: LoanCustomerOption,
  ) => void;

  onCustomerClear?: () => void;

}


/* ===========================================================
   COMPONENT
=========================================================== */

export default function LoanCustomerCard({

  customerName = "",

  customerId = "--",

  phoneNumber = "--",

  photo,

  customers = [],

  onCustomerSelect,

  onCustomerClear,

}: LoanCustomerCardProps) {


  /* =========================================================
     SELECTOR STATE
  ========================================================= */

  const [
    isOpen,
    setIsOpen,
  ] = useState(false);


  const [
    search,
    setSearch,
  ] = useState("");

  const [
  hoveredCustomerId,
  setHoveredCustomerId,
] = useState<string | null>(null);

  const selectorButtonRef =
  useRef<HTMLButtonElement | null>(null);

  /* =========================================================
   DROPDOWN VIEWPORT POSITION
   ========================================================= */

const [
  dropdownPosition,
  setDropdownPosition,
] = useState<{
  top: number;
  left: number;
  width: number;
}>({
  top: 0,
  left: 0,
  width: 0,
});


useEffect(() => {

  if (!isOpen) {
    return;
  }


  function updateDropdownPosition(): void {

    const button =
      selectorButtonRef.current;

    if (!button) {
      return;
    }


    const rect =
      button.getBoundingClientRect();


    setDropdownPosition({
      top: rect.bottom + 5,
      left: rect.left,
      width: rect.width,
    });

  }


  updateDropdownPosition();


  window.addEventListener(
    "resize",
    updateDropdownPosition,
  );

  window.addEventListener(
    "scroll",
    updateDropdownPosition,
    true,
  );


  return () => {

    window.removeEventListener(
      "resize",
      updateDropdownPosition,
    );

    window.removeEventListener(
      "scroll",
      updateDropdownPosition,
      true,
    );

  };

}, [isOpen]);


  /* =========================================================
     FILTER CUSTOMERS
  ========================================================= */

  const filteredCustomers =
    useMemo(
      () => {

        const query =
          search
            .trim()
            .toLowerCase();


        if (!query) {

          return customers;

        }


        return customers.filter(
          (
            customer,
          ) => {

            return (

              customer.customerName
                .toLowerCase()
                .includes(query)

              ||

              (customer.customerId
                .toLowerCase()
                .includes(query) || displayPaisaruleCustomerId(customer.customerId).toLowerCase().includes(query))

              ||

              (
                customer.phoneNumber ??
                ""
              )
                .toLowerCase()
                .includes(query)

            );

          },
        );

      },
      [
        customers,
        search,
      ],
    );


  /* =========================================================
     SELECT CUSTOMER
  ========================================================= */

  function handleClearCustomer(): void {

    onCustomerClear?.();

    setSearch("");

    setIsOpen(false);

  }

  function handleSelectCustomer(
    customer: LoanCustomerOption,
  ): void {

    onCustomerSelect?.(
      customer,
    );

    setSearch("");

    setIsOpen(false);

  }


  /* =========================================================
     UI
  ========================================================= */

  return (

    <div
      style={{
        ...cardStyle,

        display: "flex",
        flexDirection: "column",

        padding: "16px 18px",
      }}
    >

      {/* ===================================================
          CUSTOMER SELECTOR
      =================================================== */}

      <div
        style={{
          position: "relative",

          width: "60%",

          minWidth: 0,

          maxWidth: "60%",

          zIndex: 20,
        }}
      >

        <button
  ref={selectorButtonRef}

  type="button"

  onClick={() =>
            setIsOpen(
              (previous) =>
                !previous,
            )
          }

          style={
            selectorButtonStyle
          }

          aria-haspopup="listbox"

          aria-expanded={
            isOpen
          }
        >

          <span
            style={
              selectorButtonTextStyle
            }
          >

            {customerName ||
              "Select Customer"}

          </span>


          <span
            style={
              selectorArrowStyle
            }
          >

            {isOpen
              ? "▲"
              : "▼"}

          </span>

        </button>


        {/* =================================================
            CUSTOMER DROPDOWN
        ================================================= */}

        {isOpen && (

          <div
  style={{
    ...dropdownStyle,

    position: "fixed",

    top: dropdownPosition.top,

    left: dropdownPosition.left,

    width: dropdownPosition.width,

    right: "auto",

    zIndex: 999999,

    overflowY: "auto",

    overflowX: "hidden",

    maxHeight: "280px",

    boxSizing: "border-box",
  }}
>

            {/* =============================================
                SEARCH
            ============================================= */}

            <style>{`
              .paisarule-loan-customer-search {
                color: var(--finora-theme-text-primary, #FFFFFF) !important;
              }

              .paisarule-loan-customer-search::placeholder {
                color: var(--finora-theme-text-primary, #FFFFFF) !important;
                opacity: 1 !important;
              }

              @media (max-width: 768px) {
                .paisarule-loan-customer-search {
                  height: 36px !important;
                  min-height: 36px !important;
                  font-size: 13px !important;
                  color: var(--finora-theme-text-primary, #FFFFFF) !important;
                }

                .paisarule-loan-customer-search::placeholder {
                  color: var(--finora-theme-text-primary, #FFFFFF) !important;
                  opacity: 1 !important;
                  font-size: 13px !important;
                }
              }
            `}</style>

            <input
              type="text"

              value={
                search
              }

              onChange={
                (event) =>
                  setSearch(
                    event.target.value,
                  )
              }

              className="paisarule-loan-customer-search"
              placeholder="Search Customers..."

              autoFocus

              style={
                searchInputStyle
              }

              aria-label="Search Customers"
            />


            {/* =============================================
                CUSTOMER LIST
            ============================================= */}

            <div
              role="listbox"

              aria-label="Customer list"
            >

              {onCustomerClear ? (
                <button
                  type="button"
                  role="option"
                  aria-selected={!customerName}
                  onClick={handleClearCustomer}
                  style={{
                    width: "100%",
                    minHeight: 42,
                    display: "flex",
                    alignItems: "center",
                    padding: "8px 10px",
                    border: "none",
                    borderBottom:
                      "1px solid var(--finora-theme-border-subtle)",
                    background:
                      "var(--finora-theme-background-surface)",
                    color:
                      "var(--finora-theme-text-primary)",
                    fontFamily: "inherit",
                    fontSize: 13,
                    fontWeight: 700,
                    textAlign: "left",
                    cursor: "pointer",
                    boxSizing: "border-box",
                  }}
                >
                  Select Customer
                </button>
              ) : null}

              {filteredCustomers.length > 0 ? (

                filteredCustomers.map(
                  (
                    customer,
                  ) => {

                    const active =
                      customer.customerId ===
                      customerId;


                    return (

                      <button
                        key={
                          customer.customerId
                        }

                        type="button"

                        role="option"

                        aria-selected={
                          active
                        }

                        onClick={() =>
                          handleSelectCustomer(
                            customer,
                          )
                        }

                        onMouseEnter={() =>
  setHoveredCustomerId(
    customer.customerId,
  )
}

onMouseLeave={() =>
  setHoveredCustomerId(null)
}

                        style={
  active
    ? customerOptionActiveStyle
    : hoveredCustomerId === customer.customerId
      ? customerOptionHoverStyle
      : customerOptionStyle
}
                      >

                        <span
                          style={
                            customerOptionNameStyle
                          }
                        >

                          {
                            customer.customerName
                          }

                        </span>


                        <span
                          style={
                            customerOptionMetaStyle
                          }
                        >

                          {
                            displayPaisaruleCustomerId(customer.customerId)
                          }

                          {"  •  "}

                          {
                            customer.phoneNumber ||
                            "--"
                          }

                        </span>

                      </button>

                    );

                  },
                )

              ) : (

                <div
                  style={
                    emptyStateStyle
                  }
                >

                  {
                    customers.length === 0
                      ? "No customers available."
                      : "No customers match your search."
                  }

                </div>

              )}

            </div>

          </div>

        )}

      </div>


      {/* ===================================================
          CUSTOMER INFORMATION + PHOTO

          IMPORTANT LAYOUT:

          - Selector remains in the normal left 50% area.
          - Customer ID + Phone remain below the selector.
          - ID and Phone are displayed as compact inline rows.
          - Photo is independent from that vertical flow.
          - Photo is positioned directly on the RIGHT side
            of the existing customer card.
          - Photo top aligns with the selector top.
          - No separate photo card / background.
      =================================================== */}


      {/* =================================================
          LEFT — CUSTOMER DETAILS
      ================================================= */}

      <div
        style={{
          width: "60%",

          minWidth: 0,

          marginTop: "15px",

          display: "flex",

          flexDirection: "column",

          gap: "10px",

          boxSizing: "border-box",

          overflow: "hidden",
        }}
      >

        {/* ===============================================
            CUSTOMER ID — ROW 1
        =============================================== */}

        <div
          style={{
            width: "100%",

            minWidth: 0,

            display: "flex",

            alignItems: "center",

            gap: "6px",

            boxSizing: "border-box",
          }}
        >

          <span
            style={{
              flexShrink: 0,

              fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",

              fontSize: "12px",

              fontWeight: 600,

              letterSpacing: "0.25px",

              textTransform: "uppercase",

              color: "var(--finora-theme-text-muted)",

              whiteSpace: "nowrap",
            }}
          >

            CUST ID :

          </span>


          <span
            style={{
              minWidth: 0,

              flex: 1,

              fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",

              fontSize: "12px",

              fontWeight: 700,

              color: "var(--finora-theme-text-primary)",

              lineHeight: 1.3,

              overflow: "visible",

              textOverflow: "clip",

              whiteSpace: "nowrap",
            }}

            title={
              displayPaisaruleCustomerId(customerId || "--")
            }
          >

            {
              displayPaisaruleCustomerId(customerId || "--")
            }

          </span>

        </div>


        {/* ===============================================
            PHONE NUMBER — ROW 2
        =============================================== */}

        <div
          style={{
            width: "100%",

            minWidth: 0,

            display: "flex",

            alignItems: "center",

            gap: "6px",

            boxSizing: "border-box",
          }}
        >

          <span
            style={{
              flexShrink: 0,

              fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",

              fontSize: "12px",

              fontWeight: 600,

              letterSpacing: "0.95px",

              textTransform: "uppercase",

              color: "var(--finora-theme-text-muted)",

              whiteSpace: "nowrap",
            }}
          >

            PHONE :

          </span>


          <span
            style={{
              minWidth: 0,

              flex: 1,

              fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",

              fontSize: "12px",

              fontWeight: 700,

              color: "var(--finora-theme-text-primary)",

              lineHeight: 1.3,

              letterSpacing: "0.8px",

              overflow: "hidden",

              textOverflow: "ellipsis",

              whiteSpace: "nowrap",
            }}

            title={
              phoneNumber ||
              "--"
            }
          >

            {
              phoneNumber ||
              "--"
            }

          </span>

        </div>

      </div>


      {/* =================================================
          RIGHT — CUSTOMER PHOTO

          The photo is absolutely positioned against the
          EXISTING customer selection card.

          Therefore the selector does NOT push the photo
          downward anymore.

          The photo starts at the same top padding as the
          selector and stays on the right side.

          IMPORTANT:

          If the customer has no saved photo, the same
          presentation area is filled with the FINORA
          default identity instead of showing "No Photo".
      ================================================= */}

      <div
        style={{
          position: "absolute",

          top: "11px",

          right: "15px",

          width: "52%",

          height: "105px",

          minWidth: 0,

          display: "flex",

          alignItems: "flex-start",

          justifyContent: "flex-end",

          overflow: "hidden",

          boxSizing: "border-box",

          pointerEvents: "none",

          zIndex: 5,
        }}
      >

        <LoanCustomerPhotoFallback
          key={JSON.stringify([customerId, photo])}
          photo={photo}
          customerId={customerId}
          customerName={customerName}
          renderPhoto={(onError) => (

          <img
            onError={onError}
            src={
              photo
            }

            alt={
              customerName ||
              "Customer"
            }

            style={{
              width: "96px",

              height: "105px",

              maxWidth: "100%",

              maxHeight: "105px",

              display: "block",

              objectFit: "cover",

              objectPosition: "top right",

              borderRadius: "6px",

              imageRendering: "auto",
            }}
          />

        )}
        renderBrand={() => (

          /* =================================================
             DEFAULT FINORA IDENTITY

             Same presentation area.
             No "No Photo" text.
          ================================================= */

          <div
            style={{
              width: "96px",

              height: "105px",

              flexShrink: 0,

              display: "flex",

              alignItems: "center",

              justifyContent: "center",

              overflow: "hidden",

              borderRadius: "6px",

              border:
              "1px solid var(--finora-theme-border-strong, var(--finora-theme-border-default, #334155))",

            background:
              "linear-gradient(145deg, var(--finora-theme-surface-muted, #142238), var(--finora-theme-surface-strong, #0D192D))",

            boxShadow:
              "0 6px 18px var(--finora-theme-overlay-shadow, rgba(0,0,0,0.22))",

              boxSizing: "border-box",
            }}
          >

            <img
              src={
                finoraLogo
              }

              alt="PAISARULE"

              style={{ borderRadius: "12px",
                width: "58%",

                height: "58%",

                objectFit: "contain",

                objectPosition: "center",

                display: "block",

                filter:
                  "drop-shadow(0 4px 8px rgba(0,0,0,0.35))",
              }}
            />

          </div>

        )}
        />

      </div>

    </div>

  );

}


/* ===========================================================
   END
=========================================================== */
