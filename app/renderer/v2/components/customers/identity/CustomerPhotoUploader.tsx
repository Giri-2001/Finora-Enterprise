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
              position: "absolute",
              inset: 0,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 3,
              background: "rgba(8,15,26,.82)",
              color: "#FFFFFF",
              fontFamily: "Inter, sans-serif",
              fontWeight: 700,
              pointerEvents: "none"
            }}
          >
            <span style={{fontSize: 19}}>
              {photoStatus.match(/\d+%/)?.[0] ?? "0%"}
            </span>
            <span style={{fontSize: 10}}>
              {photoStatus.includes("99%")
                ? "Verifying"
                : "Uploading"}
            </span>
            <div style={{
              width: "74%",
              height: 3,
              background: "rgba(255,255,255,.24)",
              borderRadius: 4,
              overflow: "hidden"
            }}>
              <div style={{
                height: "100%",
                width: photoStatus.match(/\d+%/)?.[0] ?? "0%",
                background: "var(--finora-theme-brand-accent, #D4AF37)",
                transition: "width .2s ease"
              }}/>
            </div>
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
              display: "grid",
              placeItems: "center",
              width: 34,
              height: 34,
              borderRadius: "50%",
              background: "var(--finora-theme-danger, #DC2626)",
              color: "#FFFFFF",
              fontSize: 27,
              fontWeight: 700,
              lineHeight: 1
            }}>
              {"\u00D7"}
            </span>
          </button>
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
