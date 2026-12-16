import { createContext, useContext } from "react";


import {
  getLoanDocumentDownloadName,
  getLoanDocumentDisplayTitle,
} from "./paisaruleLoanDocumentIdentity.D521";

/* ==========================================================
   FINORA ENTERPRISE OS™
   DOCUMENTS STUDIO™ — PRESENTATION PARTS
   RESPONSIBILITY:
   - Keep JSX presentation out of the controller.
   - Reuse the central Documents Studio styles.
   - Keep every visual style definition outside JSX.
========================================================== */
import type {
  ChangeEvent,
  KeyboardEvent,
} from "react";

/* ==========================================================
   LUCIDE ICON SYSTEM
   ----------------------------------------------------------
   Reuse the same FINORA-wide Lucide React icon system
   already used throughout Customer Hub and other modules.
========================================================== */

import {
  BriefcaseBusiness,
  CarFront,
  FileSignature,
  Files,
  IdCard,
  Images,
  MapPinHouse,
  ShieldCheck,
} from "lucide-react";

/* ==========================================================
   CATEGORY ICON PRESENTATION
========================================================== */

const CATEGORY_ICON_SIZE = 18;
const CATEGORY_ICON_STROKE = 1.9;

import {
  formatCount,
} from "./DocumentsStudio.types";

import type {
  CategoryConfig,
  DocumentsStudioItem,
} from "./DocumentsStudio.types";
import {
  addButtonStyle,
  backButtonStyle,
  badgeStyle,
  categoryCardStyle,
  categoryGalleryBackdropStyle,
  categoryHeaderLeftStyle,
  categoryHeaderStyle,
  categoryIconStyle,
  categoryMetaStyle,
  categoryPreviewButtonStyle,
  categoryPreviewStyle,
  categoryPreviewThumbStyle,
  pdfCompactStyle,
  pdfTileStyle,
  categoryTitleStyle,
  categoryTitleWrapStyle,
  documentTileButtonStyle,
  documentTileFooterStyle,
  documentTileImageStyle,
  documentTileNameStyle,
  documentTileStyle,
  documentTileTypeStyle,
  documentTileActionsStyle,
  emptyStateStyle,
  evidencePreviewButtonStyle,
  evidencePreviewHeaderStyle,
  evidencePreviewMetaStyle,
  evidencePreviewSectionStyle,
  evidencePreviewStripStyle,
  evidencePreviewTextStyle,
  evidencePreviewTitleStyle,
  galleryGridStyle,
  galleryHeaderLeftStyle,
  galleryHeaderStyle,
  galleryMetaStyle,
  galleryTitleStyle,
  galleryTitleWrapStyle,
  galleryViewportStyle,
  itemMenuStyle,
  renameActionsStyle,
  renameButtonStyle,
  renameDialogStyle,
  renameDialogTitleStyle,
  renameInputStyle,
  viewerBackdropStyle,
  viewerCloseStyle,
  viewerContentStyle,
  viewerFrameStyle,
  viewerImageStyle,
  viewerTitleStyle,
  viewAllButtonStyle,
} from "./DocumentsStudio.styles";
/* ==========================================================
   DOCUMENT THUMB
========================================================== */
export const DocumentUploadStatusContext = createContext<{
  itemId: string | null;
  progress: number | null;
  failed: boolean;
  retry: () => void;
} | null>(null);

function useDocumentPreviewAction() {
  const upload = useContext(DocumentUploadStatusContext);

  return (
    item: DocumentsStudioItem,
    open: (item: DocumentsStudioItem) => void
  ) => {
    if (upload?.itemId === item.id) {
      if (upload.failed) {
        upload.retry();
        return;
      }

      if (upload.progress !== null && upload.progress < 100) {
        return;
      }
    }

    open(item);
  };
}


export function isUploadEvidenceVerified(
    item: DocumentsStudioItem
): boolean {

    const media=item as DocumentsStudioItem & {
        mediaId?:string;
        sha256?:string;
    };

    return (
        media.persisted===true &&
        media.persistenceMode==="cloud" &&
        typeof media.mediaId==="string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
            media.mediaId
        ) &&
        typeof media.sha256==="string" &&
        /^[0-9a-f]{64}$/.test(media.sha256)
    );
}

export function VerifiedEvidenceCounter({
    items
}: {
    items: DocumentsStudioItem[];
}) {

    const upload=useContext(DocumentUploadStatusContext);

    if(!upload){
        return <>{items.length} evidence</>;
    }

    const verified=items.filter(
        isUploadEvidenceVerified
    ).length;

    return (
        <>
            {items.length} evidence
            <span
                aria-hidden="true"
                style={{
                    display:"inline-block",
                    marginLeft:7,
                    marginRight:7,
                    opacity:0.65
                }}
            >|</span>
            <span style={{
                color:verified===items.length
                    ? "#15803D"
                    : "inherit",
                fontWeight:700
            }}>
                {verified}/{items.length} Verified
            </span>
        </>
    );
}

function DocumentUploadOverlay({
    item
}: {
    item: DocumentsStudioItem;
}) {

    const upload=useContext(DocumentUploadStatusContext);

    if(!upload) return null;

    
if(isUploadEvidenceVerified(item)){

    return (
        <span
            title="Upload verified"
            aria-label="Upload verified"
            style={{
                position:"absolute",
                inset:0,
                width:"100%",
                height:"100%",
                display:"block",
                overflow:"hidden",
                boxSizing:"border-box",
                zIndex:10,
                pointerEvents:"none"
            }}
        >
            <span
                style={{
                    position:"absolute",
                    top:4,
                    right:4,
                    width:22,
                    height:22,
                    display:"grid",
                    placeItems:"center",
                    borderRadius:"50%",
                    border:"2px solid #FFFFFF",
                    boxSizing:"border-box",
                    background:"#15803D",
                    color:"#FFFFFF"
                }}
            >
                <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    aria-hidden="true"
                >
                    <path
                        d="M5 12L10 17L19 7"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>
            </span>

            <span
                style={{
                    position:"absolute",
                    bottom:4,
                    left:"50%",
                    transform:"translateX(-50%)",
                    display:"block",
                    width:"max-content",
                    maxWidth:"calc(100% - 8px)",
                    boxSizing:"border-box",
                    padding:"3px 6px",
                    borderRadius:5,
                    background:"#15803D",
                    color:"#FFFFFF",
                    fontSize:10,
                    lineHeight:"14px",
                    fontWeight:800,
                    textAlign:"center",
                    whiteSpace:"nowrap"
                }}
            >Verified</span>
        </span>
    );
}


    if(upload.itemId!==item.id){
        return null;
    }

    if(upload.failed){

        return (
            <span
                title="Upload failed. Click photo to retry."
                aria-label="Upload failed. Click photo to retry."
                style={{
                    position:"absolute",
                    inset:0,
                    display:"grid",
                    placeItems:"center",
                    background:"rgba(0,0,0,.55)",
                    pointerEvents:"none"
                }}
            >
                
    <span style={{
        display:"flex",
        flexDirection:"column",
        alignItems:"center",
        justifyContent:"center",
        gap:5,
        pointerEvents:"none"
    }}>
        <span style={{
            width:34,
            height:34,
            borderRadius:"50%",
            background:"#FFFFFF",
            color:"#DC2626",
            display:"grid",
            placeItems:"center",
            flexShrink:0
        }}>
            <svg
                viewBox="0 0 24 24"
                width="23"
                height="23"
                aria-hidden="true"
            >
                <path
                    d="M6 6L18 18M18 6L6 18"
                    fill="none"
                    stroke="#DC2626"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                />
            </svg>
        </span>
        <span style={{
            background:"#B91C1C",
            color:"#FFFFFF",
            borderRadius:5,
            padding:"4px 10px",
            fontSize:11,
            fontWeight:800,
            whiteSpace:"nowrap"
        }}>
            Retry
        </span>
    </span>
            </span>
        );
    }

    if(upload.progress===null){
        return null;
    }

    const percentage=Math.min(
        99,
        Math.max(
            0,
            Math.floor(upload.progress)
        )
    );

    return (
        <span
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentage}
            style={{
                position:"absolute",
                inset:0,
                display:"grid",
                placeItems:"center",
                background:"rgba(0,0,0,.55)",
                pointerEvents:"none"
            }}
        >
            
    <span style={{
        display:"flex",
        flexDirection:"column",
        alignItems:"center",
        justifyContent:"center",
        gap:4,
        color:"#FFFFFF",
        pointerEvents:"none"
    }}>
        <span style={{
            position:"relative",
            width:48,
            height:48,
            display:"grid",
            placeItems:"center",
            flexShrink:0
        }}>
            <svg
                viewBox="0 0 56 56"
                width="48"
                height="48"
                aria-hidden="true"
                style={{
                    position:"absolute",
                    inset:0
                }}
            >
                <circle
                    cx="28" cy="28" r="24"
                    fill="none"
                    stroke="rgba(255,255,255,.28)"
                    strokeWidth="4"
                />
                <circle
                    cx="28" cy="28" r="24"
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth="4"
                    strokeLinecap="round"
                    pathLength={100}
                    strokeDasharray={100}
                    strokeDashoffset={100-(percentage)}
                    transform="rotate(-90 28 28)"
                />
            </svg>
            <span style={{
                fontSize:14,
                fontWeight:800,
                color:"#FFFFFF"
            }}>
                {percentage}%
            </span>
        </span>
        <span style={{
            fontSize:10,
            fontWeight:700,
            color:"#FFFFFF"
        }}>
            {percentage >= 99
                ? "Verifying"
                : "Uploading"}
        </span>
    </span>
        </span>
    );
}


interface DocumentThumbProps {
  item: DocumentsStudioItem;
  compact?: boolean;
}
export function DocumentThumb({
  item,
  compact = false,
}: DocumentThumbProps) 
{
    return (
        <span
            style={{
                position:"absolute",
                inset:0,
                width:"100%",
                height:"100%",
                display:"grid",
                placeItems:"center",
                overflow:"hidden",
                boxSizing:"border-box",
                isolation:"isolate"
            }}
        >
            <DocumentThumbOriginal
                item={item}
                compact={compact}
            />
            <DocumentUploadOverlay item={item} />
        </span>
    );
}


function DocumentThumbOriginal({
  item,
  compact = false,
}: DocumentThumbProps) {
  if (item.type === "image") {
    return (
      <img
        src={item.url || item.dataUrl}
        alt={getLoanDocumentDownloadName(item)}
        style={
          compact
            ? categoryPreviewThumbStyle
            : documentTileImageStyle
        }
      />
    );
  }
  return (
    <div
      style={
        compact
          ? pdfCompactStyle
          : pdfTileStyle
      }
    >
      PDF
    </div>
  );
}
/* ==========================================================
   DOCUMENT TILE
========================================================== */
interface DocumentTileProps {
  item: DocumentsStudioItem;
  onOpen: (item: DocumentsStudioItem) => void;
  onRename: (item: DocumentsStudioItem) => void;
  onDelete: (item: DocumentsStudioItem) => void;
}
export function DocumentTile({
  item,
  onOpen,
  onRename,
  onDelete,
}: DocumentTileProps) {
  const previewAction = useDocumentPreviewAction();
  return (
    <article
      key={item.id}
      className="paisarule-document-tile"
      style={documentTileStyle}
    >
      <button
        type="button"
        onClick={() => previewAction(item, onOpen)}
        className="paisarule-document-tile-preview" style={{
            ...documentTileButtonStyle,
            position:"relative",
            overflow:"hidden",
            isolation:"isolate",
            padding:0
        }}
        aria-label={`View ${getLoanDocumentDownloadName(item)}`}
      >
        <DocumentThumb item={item} />
      </button>
      <div style={documentTileFooterStyle}>
        <div
          className="paisarule-document-name" style={documentTileNameStyle}
          title={getLoanDocumentDownloadName(item)}
        >
          {getLoanDocumentDownloadName(item)}
        </div>
        <div className="paisarule-document-type" style={documentTileTypeStyle}>
          {item.type === "pdf"
            ? "PDF"
            : "Photo"}
        </div>
        <div
          style={documentTileActionsStyle}
        >
          <button
            type="button"
            style={renameButtonStyle}
            onClick={() => onRename(item)}
          >
            Rename
          </button>
          <button
            type="button"
            style={itemMenuStyle}
            onClick={() => onDelete(item)}
            title="Remove"
            aria-label={`Remove ${getLoanDocumentDownloadName(item)}`}
          >
            ×
          </button>
        </div>
      </div>
    </article>
  );
}
/* ==========================================================
   CATEGORY CARD
========================================================== */
interface CategoryCardProps {
  category: CategoryConfig;
  items: DocumentsStudioItem[];
  onOpenCategory: (
    categoryId: CategoryConfig["id"],
  ) => void;
  onOpenItem: (
    item: DocumentsStudioItem,
  ) => void;
  onUpload: (
    categoryId: CategoryConfig["id"],
  ) => void;
}
export function CategoryCard({
  category,
  items,
  onOpenCategory,
  onOpenItem,
  onUpload,
}: CategoryCardProps) {
  const previewAction = useDocumentPreviewAction();
  return (
    <section
      key={category.id}
      className="paisarule-document-category-card"
      style={categoryCardStyle}
    >
      <div style={categoryHeaderStyle}>
        <div
          style={categoryHeaderLeftStyle}
        >
         
        <div
  style={categoryIconStyle}
  aria-hidden="true"
>
  {category.icon === "id-card" && (
    <IdCard
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "map-pin-house" && (
    <MapPinHouse
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "briefcase-business" && (
    <BriefcaseBusiness
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "car-front" && (
    <CarFront
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "file-signature" && (
    <FileSignature
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "shield-check" && (
    <ShieldCheck
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "files" && (
    <Files
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}

  {category.icon === "images" && (
    <Images
      size={CATEGORY_ICON_SIZE}
      strokeWidth={CATEGORY_ICON_STROKE}
    />
  )}
</div>

          <div
            style={categoryTitleWrapStyle}
          >
            <div style={categoryTitleStyle}>
              {category.title}
            </div>
            <div className="paisarule-documents-readable-text" style={categoryMetaStyle}>
              {formatCount(items.length)}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            onOpenCategory(category.id)
          }
          style={viewAllButtonStyle}
        >
          View All
        </button>
      </div>
      <div className="paisarule-category-preview-grid" style={categoryPreviewStyle}>
        {items
          .slice(0, 10)
          .map((item) => (
            <button className="paisarule-category-document-preview"
              key={item.id}
              type="button"
              onClick={() =>
                previewAction(item, onOpenItem)
              }
              style={{
            ...categoryPreviewButtonStyle,
            position:"relative",
            overflow:"hidden",
            isolation:"isolate",
            padding:0
        }}
              title={getLoanDocumentDownloadName(item)}
            >
              <DocumentThumb
                item={item}
                compact
              />
            </button>
          ))}
        {items.length === 0 && (
          <div style={emptyStateStyle}>
            No uploads yet
          </div>
        )}
      </div>
      <button className="paisarule-category-add-document"
        type="button"
        onClick={() => onUpload(category.id)}
        style={addButtonStyle}
      >
        + Add Document
      </button>
    </section>
  );
}
/* ==========================================================
   EVIDENCE PREVIEW
========================================================== */
interface EvidencePreviewProps {
  items: DocumentsStudioItem[];
  onOpen: (item: DocumentsStudioItem) => void;
}
export function EvidencePreview({
  items,
  onOpen,
}: EvidencePreviewProps) {
  const previewAction = useDocumentPreviewAction();
  return (
    <section
      className="paisarule-evidence-preview-card"
      style={evidencePreviewSectionStyle}
    >
      <div
        style={evidencePreviewHeaderStyle}
      >
        <div
          style={evidencePreviewTextStyle}
        >
          <div
            style={evidencePreviewTitleStyle}
          >
            All Evidence Gallery
          </div>
          <div
            style={evidencePreviewMetaStyle}
          >
            {formatCount(items.length)}{" "}
            across document categories.
          </div>
        </div>
        <span style={badgeStyle}>
          Preview
        </span>
      </div>
      <div
        style={evidencePreviewStripStyle}
      >
        {items
          .slice(0, 10)
          .map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => previewAction(item, onOpen)}
              style={{
            ...evidencePreviewButtonStyle,
            position:"relative",
            overflow:"hidden",
            isolation:"isolate",
            padding:0
        }}
            >
              <DocumentThumb
                item={item}
                compact
              />
            </button>
          ))}
        {items.length === 0 && (
          <div style={emptyStateStyle}>
            Your evidence preview will
            appear here after uploads.
          </div>
        )}
      </div>
    </section>
  );
}
/* ==========================================================
   CATEGORY GALLERY
========================================================== */
interface CategoryGalleryProps {
  category: CategoryConfig;
  items: DocumentsStudioItem[];
  onBack: () => void;
  onUpload: () => void;
  onOpen: (item: DocumentsStudioItem) => void;
  onRename: (item: DocumentsStudioItem) => void;
  onDelete: (item: DocumentsStudioItem) => void;
}
export function CategoryGallery({
  category,
  items,
  onBack,
  onUpload,
  onOpen,
  onRename,
  onDelete,
}: CategoryGalleryProps) {
  return (
    <div style={categoryGalleryBackdropStyle}>
      <div style={galleryHeaderStyle}>
        <div
          style={galleryHeaderLeftStyle}
        >
          <button
            type="button"
            onClick={onBack}
            style={backButtonStyle}
          >
            ← Back
          </button>
          <div style={galleryTitleWrapStyle}>
            <div style={galleryTitleStyle}>
              {category.title}
            </div>
            <div className="paisarule-documents-readable-text" style={galleryMetaStyle}>
            {formatCount(items.length)}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onUpload}
          style={addButtonStyle}
        >
          + Add Document
        </button>
      </div>
      <div style={galleryViewportStyle}>
        <div className="paisarule-documents-gallery paisarule-view-all-grid" style={galleryGridStyle}>
          {items.map((item) => (
            <DocumentTile
              key={item.id}
              item={item}
              onOpen={onOpen}
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
          {items.length === 0 && (
            <div style={emptyStateStyle}>
              No documents in this category
              yet. Use{" "}
              <strong>
                + Add Document
              </strong>{" "}
              to upload the first item.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
/* ==========================================================
   RENAME DIALOG
========================================================== */
interface RenameDialogProps {
  value: string;
  onChange: (
    event: ChangeEvent<HTMLInputElement>,
  ) => void;
  onKeyDown: (
    event: KeyboardEvent<HTMLInputElement>,
  ) => void;
  onCancel: () => void;
  onSave: () => void;
}
export function RenameDialog({
  value,
  onChange,
  onKeyDown,
  onCancel,
  onSave,
}: RenameDialogProps) {
  return (
    <div style={viewerBackdropStyle}>
      <div style={renameDialogStyle}>
        <div
          style={renameDialogTitleStyle}
        >
          Rename Upload
        </div>
        <input
          autoFocus
          value={value}
          onChange={onChange}
          onKeyDown={onKeyDown}
          style={renameInputStyle}
        />
        <div style={renameActionsStyle}>
          <button
            type="button"
            onClick={onCancel}
            style={backButtonStyle}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            style={addButtonStyle}
          >
            Save Name
          </button>
        </div>
      </div>
    </div>
  );
}
/* ==========================================================
   FULL SCREEN VIEWER
========================================================== */
interface DocumentViewerProps {
  item: DocumentsStudioItem;
  onClose: () => void;
}
export function DocumentViewer({
  item,
  onClose,
}: DocumentViewerProps) {
  return (
    <div
      style={viewerBackdropStyle}
      onClick={(event) => {
        if (
          event.target ===
          event.currentTarget
        ) {
          onClose();
        }
      }}
    >
      <button
        type="button"
        onClick={onClose}
        style={viewerCloseStyle}
        aria-label="Close viewer"
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{
            display: "block",
            flex: "0 0 auto",
            pointerEvents: "none",
          }}
        >
          <path
            d="M6 6L18 18M18 6L6 18"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <div style={viewerContentStyle}>
        <div style={viewerTitleStyle}>
          {getLoanDocumentDownloadName(item)}
        </div>
        {item.type === "image" ? (
          <img
            src={item.url || item.dataUrl}
            alt={getLoanDocumentDownloadName(item)}
            style={viewerImageStyle}
          />
        ) : (
          <iframe
            title={getLoanDocumentDownloadName(item)}
            src={item.url || item.dataUrl}
            style={viewerFrameStyle}
          />
        )}
      </div>
    </div>
  );
}
