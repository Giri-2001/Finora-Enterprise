/* ===========================================================
   FINORA ENTERPRISE OS™

   CUSTOMER PHOTO UPLOADER™

   Reusable identity photo upload component.

   Responsibility:
   - File selection
   - Image preview
   - Remove photo
   - Presentation delegated to styles module
=========================================================== */

import type {
  ChangeEvent,
} from "react";

import {
  wrapperStyle,
  previewStyle,
  imageStyle,
  infoStyle,
  titleStyle,
  descriptionStyle,
  buttonRowStyle,
  buttonStyle,
  removeButtonStyle,
  hiddenInputStyle,
  emptyPhotoStyle,
} from "./CustomerPhotoUploader.styles";

/* ===========================================================
   TYPES
=========================================================== */

interface CustomerPhotoUploaderProps {

  onOriginalFileChange?: (
    file: File | null
  ) => void;

  originalFileRequired?: boolean;

  photoBusy?: boolean;
  photoStatus?: string;
  onPhotoRetry?: () => void;
  canRetryPhoto?: boolean;
  canRemovePhoto?: boolean;

  imageUrl: string;

  onImageChange: (
    image: string,
  ) => void;

}

/* ===========================================================
   COMPONENT
=========================================================== */

export default function CustomerPhotoUploader({

  imageUrl,

  onImageChange,

  onOriginalFileChange,
  originalFileRequired = false,
  photoBusy = false,
  photoStatus = "",
  onPhotoRetry,
  canRetryPhoto = false,
  canRemovePhoto,
}: CustomerPhotoUploaderProps) {

  /* =========================================================
     FILE SELECTION
  ========================================================= */

  function handleFileSelect(
    event: ChangeEvent<HTMLInputElement>,
  ): void {

    const file =
      event.target.files?.[0];

    if (!file) {

      return;

    }

    if (photoBusy) {
      return;
    }

    if (onOriginalFileChange) {

      // Preserve the selected original File.
      // No Base64, compression, resize or transcoding.

      event.target.value = "";

      onOriginalFileChange(file);

      return;
    }

    if (originalFileRequired) {

      event.target.value = "";

      return;
    }

    // Existing legacy caller compatibility only.

    const reader =
      new FileReader();

    reader.onload = () => {

      onImageChange(
        String(reader.result),
      );

    };

    reader.readAsDataURL(file);

  }

  /* =========================================================
     REMOVE PHOTO
  ========================================================= */

  function removePhoto(): void {

    if (photoBusy) {
      return;
    }

    if (onOriginalFileChange) {

      onOriginalFileChange(null);

      return;
    }

    if (originalFileRequired) {
      return;
    }

    onImageChange("");

  }

  /* =========================================================
     UI
  ========================================================= */

  return (

    <section
      style={wrapperStyle}
    >

      {/* ===================================================
          PHOTO PREVIEW
      =================================================== */}

      <div
        style={{
          ...previewStyle,
          position: "relative",
          overflow: "hidden"
        }}
      >

        {imageUrl ? (

          <img

            src={imageUrl}

            alt="Customer"

            style={imageStyle}

          />

        ) : (

          <span
            style={emptyPhotoStyle}
          >

            PHOTO

          </span>

        )}
        
{originalFileRequired && photoBusy && (
    <div
        role="status"
        aria-live="polite"
        style={{
            position:"absolute",
            inset:0,
            display:"grid",
            placeItems:"center",
            background:"rgba(8,15,26,.65)",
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
                    strokeDashoffset={100-(Math.min(99,Math.max(0,Number(photoStatus.match(/(\d+)%/)?.[1] ?? 0))))}
                    transform="rotate(-90 28 28)"
                />
            </svg>
            <span style={{
                fontSize:14,
                fontWeight:800,
                color:"#FFFFFF"
            }}>
                {Math.min(99,Math.max(0,Number(photoStatus.match(/(\d+)%/)?.[1] ?? 0)))}%
            </span>
        </span>
        <span style={{
            fontSize:10,
            fontWeight:700,
            color:"#FFFFFF"
        }}>
            {Math.min(99,Math.max(0,Number(photoStatus.match(/(\d+)%/)?.[1] ?? 0))) >= 99
                ? "Verifying"
                : "Uploading"}
        </span>
    </span>
    </div>
)}

        {originalFileRequired &&
         !photoBusy &&
         photoStatus.startsWith("Upload failed") && (
          <button
            type="button"
            aria-label="Retry photo upload"
            title={canRetryPhoto
              ? "Click to retry the same photo"
              : "Select the original photo again"}
            disabled={!canRetryPhoto || !onPhotoRetry}
            onClick={onPhotoRetry}
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "rgba(8,15,26,.65)",
              pointerEvents: "auto",
              cursor: canRetryPhoto ? "pointer" : "default",
              border: 0,
              padding: 0,
              width: "100%",
              height: "100%"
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
            {canRetryPhoto ? "Retry" : "Reselect"}
        </span>
    </span></button>
        )}

{originalFileRequired &&
 !photoBusy &&
 Boolean(imageUrl) &&
 photoStatus === "Uploaded: 100%" && (
    
    <>
        <span
            title="Upload verified"
            aria-label="Upload verified"
            style={{
                position:"absolute",
                top:4,
                right:4,
                width:23,
                height:23,
                background:"#15803D",
                color:"#FFFFFF",
                border:"2px solid #FFFFFF",
                borderRadius:"50%",
                display:"grid",
                placeItems:"center",
                boxSizing:"border-box",
                pointerEvents:"none"
            }}
        >
            <svg
                viewBox="0 0 24 24"
                width="15"
                height="15"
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
        <span style={{
            position:"absolute",
            bottom:4,
            left:"50%",transform:"translateX(-50%)",
            background:"#15803D",
            color:"#FFFFFF",
            borderRadius:5,
            padding:"3px 5px",
            fontSize:10,
            fontWeight:800,
            textAlign:"center",
            overflowWrap:"normal",
            whiteSpace:"nowrap",
            pointerEvents:"none"
        }}>Verified</span>
    </>
)}



      </div>

      {/* ===================================================
          PHOTO INFORMATION
      =================================================== */}

      <div
        style={infoStyle}
      >

        <p
          style={titleStyle}
        >

          Customer Photo

        </p>

        <p
          style={descriptionStyle}
        >

          Add a customer photo for the PAISARULE identity card.

        </p>

        {/* ===============================================
            ACTIONS
        =============================================== */}

        <div
          style={buttonRowStyle}
        >

          <label
            style={buttonStyle}
          >

            Upload Photo

            <input

              hidden

              type="file"

              accept="image/*" disabled={photoBusy || (originalFileRequired && !onOriginalFileChange)}

              style={
                hiddenInputStyle
              }

              onChange={
                handleFileSelect
              }

            />

          </label>

          {(originalFileRequired
            ? Boolean(canRemovePhoto)
            : Boolean(imageUrl)) && (

            <button

              type="button" disabled={photoBusy || (originalFileRequired && !onOriginalFileChange)}

              style={
                removeButtonStyle
              }

              onClick={
                removePhoto
              }

            >

              Remove

            </button>

          )}

        </div>

      </div>

    </section>

  );

}
