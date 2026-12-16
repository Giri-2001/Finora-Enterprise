import { downloadCloudLoanOriginal } from "../../../storage/adapters/paisaruleCloudLoanDocuments.D521";
import { getPaisaruleVerifiedNumberingScope } from "../../../services/business/businessContextService";
import {
  getLoanDocumentDisplayTitle,
} from "../../loans/documents/paisaruleLoanDocumentIdentity.D521";

/* ===========================================================
   FINORA ENTERPRISE OS™

   COLLECTION STUDIO™

   LOAN DOCUMENTS / IMAGES

   RESPONSIBILITY

   - Display documents belonging only to selected loan
   - Display persisted live image previews
   - Display persisted PDF documents
   - Display total document count
   - Provide individual View action for every document
   - Provide View All Documents action
   - Open image in full-size viewer
   - Open PDF in browser viewer
   - Never create dummy documents
   - Presentation only

   IMPORTANT

   - No business logic
   - No persistence
   - No repository access
   - No localStorage
   - No filesystem access
   - No Electron IPC
   - No local theme system
   - No responsive logic
   - No image generation
=========================================================== */

// ============================================================
// IMPORTS
// ============================================================

import { Capacitor } from "@capacitor/core";
import { useEffect, useMemo, useState } from "react";

import { useResponsive } from "../../../utils/responsive";

import { Files } from "lucide-react";

import type { DocumentsStudioItem } from "../../loans/documents/DocumentsStudio";

import { loanDocumentsStyles } from "./LoanDocuments.styles";

// ============================================================
// TYPES
// ============================================================

interface LoanDocumentsProps {
  documents?: DocumentsStudioItem[];
  loanId: string;
  customerId: string;
}

// ============================================================
// DOCUMENT WITH OPTIONAL PERSISTED DATA URL
// ============================================================

type CloudCollectionDocument = DocumentsStudioItem & {
  mediaId?: string;
  sha256?: string;
};

type VerifiedPreviewState = {
  key: string;
  urls: Record<string,string>;
};

// ============================================================
// DOCUMENT SOURCE
// ============================================================



// ============================================================
// DOCUMENT TYPE LABEL
// ============================================================

function getDocumentTypeLabel(document: DocumentsStudioItem): string {
  if (document.type === "pdf") {
    return "PDF";
  }

  const mimeType = String(document.mimeType ?? "")
    .trim()
    .toLowerCase();

  if (mimeType.includes("png")) {
    return "PNG";
  }

  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) {
    return "JPG";
  }

  if (mimeType.includes("webp")) {
    return "WEBP";
  }

  if (mimeType.includes("gif")) {
    return "GIF";
  }

  return "IMAGE";
}

// ============================================================
// COMPONENT
// ============================================================

export default function LoanDocuments({
  documents = [],
  loanId,
  customerId
}: LoanDocumentsProps) {
  const { tokens } = useResponsive();

  const isTablet = tokens.meta.viewport === "tablet";

  // FINORA_AP03_R009_R3 - ANDROID MOBILE GALLERY
  const isAndroidMobile =
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android" &&
    tokens.meta.viewport === "mobile";
  // ==========================================================
  // NORMALIZED DOCUMENTS
  // ==========================================================

  const normalizedDocuments = useMemo(
    () =>
      Array.isArray(documents)
        ? documents.filter((document) => Boolean(document?.id))
        : [],
    [documents],
  );

  // PAISARULE T154-R163B
  // Authenticated document bytes, scoped to the selected loan.

  const scope = getPaisaruleVerifiedNumberingScope();

  const scopeKey = scope
    ? JSON.stringify(scope)
    : "";

  const manifest = JSON.stringify(
    normalizedDocuments.map(item=>{

      const doc=item as CloudCollectionDocument;

      return {
        id:doc.id,
        customerId:doc.customerId,
        mediaId:doc.mediaId,
        sha256:doc.sha256,
        size:doc.size,
        originalName:doc.originalName,
        mimeType:doc.mimeType,
        type:doc.type
      };
    })
  );

  const previewKey=JSON.stringify([
    scopeKey,
    loanId,
    customerId,
    manifest
  ]);

  const [verifiedPreviews,setVerifiedPreviews]=
    useState<VerifiedPreviewState>({
      key:"",
      urls:{}
    });

  const activeUrls=
    scopeKey &&
    verifiedPreviews.key===previewKey
      ? verifiedPreviews.urls
      : {};

  function getDocumentSource(
    document:DocumentsStudioItem
  ):string{

    const current=
      getPaisaruleVerifiedNumberingScope();

    if(
      !current ||
      JSON.stringify(current)!==scopeKey
    ){
      return "";
    }

    return activeUrls[document.id] ?? "";
  }

  useEffect(()=>{

    const controller=new AbortController();

    const urls=new Set<string>();

    const currentScope=
      getPaisaruleVerifiedNumberingScope();

    const key=previewKey;

    let stopped=false;

    setVerifiedPreviews({
      key,
      urls:{}
    });

    function isCurrent():boolean{

      return (
        !stopped &&
        !controller.signal.aborted &&
        Boolean(scopeKey) &&
        JSON.stringify(
          getPaisaruleVerifiedNumberingScope()
        )===scopeKey
      );
    }

    function dispose():void{

      stopped=true;

      controller.abort();

      for(const url of urls){
        URL.revokeObjectURL(url);
      }

      urls.clear();
    }

    if(
      !currentScope ||
      !/^[a-f0-9]{64}$/.test(currentScope.binding) ||
      !loanId ||
      !customerId ||
      !isCurrent()
    ){

      return dispose;
    }

    const timer=window.setInterval(()=>{

      if(!isCurrent()){

        window.clearInterval(timer);

        dispose();

        setVerifiedPreviews({
          key:"",
          urls:{}
        });
      }

    },500);

    void(async()=>{

      const items=JSON.parse(
        manifest
      ) as CloudCollectionDocument[];

      for(const item of items){

        if(!isCurrent())break;

        if(
          item.customerId!==customerId ||
          !item.mediaId ||
          !item.sha256 ||
          typeof item.size!=="number" ||
          !Number.isSafeInteger(item.size) ||
          item.size<1 ||
          item.size>8388608
        ){
          continue;
        }

        try{

          const result=
            await downloadCloudLoanOriginal({

              loanId,

              customerId,

              mediaId:item.mediaId,

              expectedSha256:item.sha256,

              expectedSize:item.size,

              browserBinding:currentScope.binding

            },{
              signal:controller.signal
            });

          if(!isCurrent())break;

          if(
            result.originalName!==item.originalName ||
            result.mimeType!==item.mimeType
          ){
            continue;
          }

          const mime=String(
            result.mimeType
          ).toLowerCase();

          const safeImage=[
            "image/png",
            "image/jpeg",
            "image/webp",
            "image/gif"
          ].includes(mime);

          const safePdf=mime==="application/pdf";

          if(
            (item.type==="image" && !safeImage) ||
            (item.type==="pdf" && !safePdf) ||
            (item.type!=="image" && item.type!=="pdf")
          ){
            continue;
          }

          const url=URL.createObjectURL(result.blob);

          urls.add(url);

          setVerifiedPreviews(previous=>{

            if(
              !isCurrent() ||
              previous.key!==key
            ){
              return previous;
            }

            return {
              key,
              urls:{
                ...previous.urls,
                [item.id]:url
              }
            };
          });

        }catch{

          if(!isCurrent())break;

          console.warn(
            "PAISARULE_COLLECTION_DOCUMENT_READ_FAILED"
          );
        }
      }

    })();

    return ()=>{

      window.clearInterval(timer);

      dispose();
    };

  },[
    previewKey,
    scopeKey,
    loanId,
    customerId,
    manifest
  ]);

  // ==========================================================
  // FULL VIEWER DOCUMENT
  // ==========================================================

  const [viewerDocument, setViewerDocument] =
    useState<DocumentsStudioItem | null>(null);

  // ==========================================================
  // VIEW ALL MODE
  // ==========================================================

  const [viewAllOpen, setViewAllOpen] = useState(false);

  useEffect(()=>{

    if(
      viewerDocument &&
      !activeUrls[viewerDocument.id]
    ){
      setViewerDocument(null);
    }

  },[viewerDocument,verifiedPreviews,previewKey]);

  // ==========================================================
  // IMAGE LOAD FAILURES
  // ==========================================================

  const [failedDocumentIds, setFailedDocumentIds] = useState<Set<string>>(
    () => new Set(),
  );

  // ==========================================================
  // RESET PRESENTATION STATE WHEN DOCUMENTS CHANGE
  // ==========================================================

  useEffect(() => {
    setViewerDocument(null);

    setViewAllOpen(false);

    setFailedDocumentIds(new Set());
  }, [previewKey]);

  // ==========================================================
  // DOCUMENT OPEN
  // ==========================================================

  function openDocument(document: DocumentsStudioItem): void {
    const source = getDocumentSource(document);

    if (!source) {
      return;
    }

    // --------------------------------------------------------
    // PDF
    // --------------------------------------------------------

    // PDF and image documents use the in-app viewer.

    // --------------------------------------------------------
    // IMAGE
    // --------------------------------------------------------

    setViewerDocument(document);
  }

  // ==========================================================
  // CLOSE FULL IMAGE VIEWER
  // ==========================================================

  function closeViewer(): void {
    setViewerDocument(null);
  }

  // ==========================================================
  // CLOSE VIEW ALL MODAL
  // ==========================================================

  function closeViewAll(): void {
    setViewAllOpen(false);
  }

  // ==========================================================
  // IMAGE ERROR
  // ==========================================================

  function handleImageError(documentId: string): void {
    setFailedDocumentIds((current) => {
      const next = new Set(current);

      next.add(documentId);

      return next;
    });
  }

  // ==========================================================
  // IMAGE PREVIEW
  // ==========================================================

  function renderImagePreview(
    document: DocumentsStudioItem,
    mode: "tile" | "viewer",
  ) {
    const source = getDocumentSource(document);

    const failed = failedDocumentIds.has(document.id);

    if (!source || failed) {
      return (
        <div
          style={
            mode === "viewer"
              ? loanDocumentsStyles.viewerPlaceholder
              : loanDocumentsStyles.placeholder
          }
        >
          <span style={loanDocumentsStyles.placeholderIcon}>IMG</span>

          <span style={loanDocumentsStyles.placeholderText}>
            PREVIEW UNAVAILABLE
          </span>
        </div>
      );
    }

    return (
      <img
        src={source}
        alt={getLoanDocumentDisplayTitle(document)}
        style={
          mode === "viewer"
            ? loanDocumentsStyles.viewerImage
            : loanDocumentsStyles.image
        }
        onError={() => handleImageError(document.id)}
      />
    );
  }

  // ==========================================================
  // DOCUMENT PREVIEW
  // ==========================================================

  function renderDocumentPreview(document: DocumentsStudioItem) {
    if (document.type === "image") {
      return renderImagePreview(document, "tile");
    }

    return (
      <div style={loanDocumentsStyles.pdfPlaceholder}>
        <span style={loanDocumentsStyles.pdfIcon}>PDF</span>

        <span style={loanDocumentsStyles.pdfText}>
          {getDocumentTypeLabel(document)}
        </span>
      </div>
    );
  }

  // ==========================================================
  // DOCUMENT COUNT BADGE
  // ==========================================================

  const documentCountBadge: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: "76px",
    height: "30px",
    padding: "0 12px",
    boxSizing: "border-box",
    border: "1px solid #d8a72b",
    borderRadius: "999px",
    background: "#fff8dc",
    color: "#8a6100",
    fontSize: "12px",
    fontWeight: 700,
    lineHeight: 1,
    whiteSpace: "nowrap",
    flexShrink: 0,
  };

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <>
      <section aria-label="Loan Documents" style={loanDocumentsStyles.section}>
        {/* ==================================================
            SECTION HEADER
        ================================================== */}

        <div style={loanDocumentsStyles.header}>
          <div style={loanDocumentsStyles.headerTitle}>
            <Files
              aria-hidden="true"
              style={loanDocumentsStyles.headerIcon}
            />

            <div style={loanDocumentsStyles.headerContent}>
              <h2 style={loanDocumentsStyles.title}>
                LOAN DOCUMENTS / IMAGES
              </h2>

              <p style={loanDocumentsStyles.subtitle}>
                Documents and images attached to this loan.
              </p>
            </div>
          </div>

          {/* ==================================================
              HEADER ACTIONS

              COUNT + VIEW ALL
          ================================================== */}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              gap: "10px",
              flexShrink: 0,
            }}
          >
            {/* ------------------------------------------------
                TOTAL DOCUMENT COUNT
            ------------------------------------------------ */}

            <span
              style={documentCountBadge}
              aria-label={`${normalizedDocuments.length} ${
                normalizedDocuments.length === 1 ? "document" : "documents"
              }`}
            >
              {normalizedDocuments.length}{" "}
              {normalizedDocuments.length === 1 ? "document" : "documents"}
            </span>

            {/* ------------------------------------------------
                VIEW ALL DOCUMENTS
            ------------------------------------------------ */}

            <button
              type="button"
              style={loanDocumentsStyles.viewAllButton}
              onClick={() => setViewAllOpen(true)}
              disabled={normalizedDocuments.length === 0}
            >
              VIEW ALL

              <span aria-hidden="true" style={{
                  ...loanDocumentsStyles.arrow,
                  color: "inherit",
                  opacity: 1,
                  filter: "none",
                  fontWeight: 800,
                  fontSize: 18,
                  transform: "translateY(-2px)",
                }}>
                →
              </span>
            </button>
          </div>
        </div>

        {/* ==================================================
            DOCUMENT GRID
        ================================================== */}

        {normalizedDocuments.length === 0 ? (
          <div style={loanDocumentsStyles.emptyState}>
            <strong style={loanDocumentsStyles.emptyStateTitle}>
              No loan documents
            </strong>

            <span style={loanDocumentsStyles.emptyStateMessage}>
              No documents are currently stored for this loan.
            </span>
          </div>
        ) : (
          <div
  style={{
    ...loanDocumentsStyles.grid,
    ...(isTablet
      ? {
          gridTemplateColumns:
            "repeat(3, minmax(0, 1fr))",
        }
      : {}),
    ...(isAndroidMobile
      ? {
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gap: "12px",
          alignItems: "stretch",
        }
      : {}),
  }}
>
            {normalizedDocuments.slice(0, isAndroidMobile ? 4 : isTablet ? 3 : 5).map((document) => (
              <article
                key={document.id}
                style={{
                  ...loanDocumentsStyles.allDocumentCard,
                  ...(isAndroidMobile
                    ? { width: "100%", minWidth: 0 }
                    : {}),
                }}
              >
                <button
                  type="button"
                  aria-label={`View ${getLoanDocumentDisplayTitle(document)}`}
                  title={`View ${getLoanDocumentDisplayTitle(document)}`}
                  style={{
                    ...loanDocumentsStyles.documentButton,
                    ...(isAndroidMobile
                      ? {
                          width: "100%",
                          aspectRatio: "1 / 1.05",
                          minHeight: "130px",
                        }
                      : {}),
                  }}
                  onClick={() => openDocument(document)}
                >
                  {renderDocumentPreview(document)}
                </button>

                <div style={loanDocumentsStyles.allDocumentInfo}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      ...(isAndroidMobile
                        ? {
                            flexDirection: "column" as const,
                            alignItems: "stretch" as const,
                            width: "100%",
                          }
                        : {}),
                      gap: "8px",
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={loanDocumentsStyles.allDocumentName}
                      title={getLoanDocumentDisplayTitle(document)}
                    >
                      {getLoanDocumentDisplayTitle(document)}
                    </span>

                    <button
                      type="button"
                      aria-label={`View ${getLoanDocumentDisplayTitle(document)}`}
                      title={`View ${getLoanDocumentDisplayTitle(document)}`}
                      style={{
                        ...loanDocumentsStyles.viewAllButton,
                        ...(isAndroidMobile
                          ? {
                              width: "100%",
                              minWidth: 0,
                              justifyContent: "center",
                            }
                          : {}),
                      }}
                      onClick={() => openDocument(document)}
                    >
                      {document.type === "pdf" ? "OPEN" : "VIEW"}
                    </button>
                  </div>

                  <span style={loanDocumentsStyles.allDocumentType}>
                    {getDocumentTypeLabel(document)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* ======================================================
          VIEW ALL DOCUMENTS MODAL
      ====================================================== */}

      {viewAllOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="All Loan Documents"
          style={loanDocumentsStyles.viewerBackdrop}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeViewAll();
            }
          }}
        >
          <div style={loanDocumentsStyles.viewerContent}>
            <div style={loanDocumentsStyles.viewerHeader}>
              <div>
                <strong style={loanDocumentsStyles.viewerTitle}>
                  ALL LOAN DOCUMENTS
                </strong>

                <span style={loanDocumentsStyles.viewerMeta}>
                  {normalizedDocuments.length} document
                  {normalizedDocuments.length === 1 ? "" : "s"}
                </span>
              </div>

              <button
                type="button"
                aria-label="Close all documents"
                style={loanDocumentsStyles.viewerClose}
                onClick={closeViewAll}
              >
                ×
              </button>
            </div>

            <div style={loanDocumentsStyles.allDocumentsGrid}>
              {normalizedDocuments.map((document) => (
                <article
                  key={document.id}
                  style={loanDocumentsStyles.allDocumentCard}
                >
                  <button
                    type="button"
                    aria-label={`View ${getLoanDocumentDisplayTitle(document)}`}
                    title={`View ${getLoanDocumentDisplayTitle(document)}`}
                    style={loanDocumentsStyles.allDocumentPreview}
                    onClick={() => openDocument(document)}
                  >
                    {renderDocumentPreview(document)}
                  </button>

                  <div style={loanDocumentsStyles.allDocumentInfo}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "8px",
                        minWidth: 0,
                      }}
                    >
                      <span
                        style={loanDocumentsStyles.allDocumentName}
                        title={getLoanDocumentDisplayTitle(document)}
                      >
                        {getLoanDocumentDisplayTitle(document)}
                      </span>

                      <button
                        type="button"
                        aria-label={`View ${getLoanDocumentDisplayTitle(document)}`}
                        title={`View ${getLoanDocumentDisplayTitle(document)}`}
                        style={loanDocumentsStyles.viewAllButton}
                        onClick={() => openDocument(document)}
                      >
                        {document.type === "pdf" ? "OPEN" : "VIEW"}
                      </button>
                    </div>

                    <span style={loanDocumentsStyles.allDocumentType}>
                      {getDocumentTypeLabel(document)}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ======================================================
          FULL IMAGE VIEWER
      ====================================================== */}

      {viewerDocument && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={getLoanDocumentDisplayTitle(viewerDocument)}
          style={loanDocumentsStyles.imageViewerBackdrop}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeViewer();
            }
          }}
        >
          <div style={loanDocumentsStyles.imageViewerContent}>
            <div style={loanDocumentsStyles.imageViewerHeader}>
              <span
                style={loanDocumentsStyles.imageViewerTitle}
                title={getLoanDocumentDisplayTitle(viewerDocument)}
              >
                {getLoanDocumentDisplayTitle(viewerDocument)}
              </span>

              <button
                type="button"
                aria-label="Close image viewer"
                style={loanDocumentsStyles.viewerClose}
                onClick={closeViewer}
              >
                ×
              </button>
            </div>

            <div style={loanDocumentsStyles.imageViewerBody}>
              {viewerDocument.type === "pdf" ? (
                <iframe
                  title={getLoanDocumentDisplayTitle(viewerDocument)}
                  src={getDocumentSource(viewerDocument)}
                  style={{
                    width: "100%",
                    height: "min(75vh, 900px)",
                    border: 0,
                    background: "white",
                  }}
                />
              ) : renderImagePreview(viewerDocument, "viewer")}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// ============================================================
// END
// ============================================================