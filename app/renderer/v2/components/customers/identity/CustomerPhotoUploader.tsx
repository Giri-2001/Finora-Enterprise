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
        style={previewStyle}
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

          {imageUrl && (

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
