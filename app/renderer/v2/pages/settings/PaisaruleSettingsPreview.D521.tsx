import {
  showFinoraDialog,
} from "../../components/common/dialog/finoraDialog.service";

function useSettingsResultPopup(
  message: string,
  heading: string,
  kind: "error" | "warning" = "error"
): void {

  const lastMessage = useRef("");

  useEffect(() => {

    if (!message) {

      lastMessage.current = "";

      return;

    }

    // Loading status is not a Save result.
    if (
      message ===
      "Verifying PAISARULE Business Identity."
    ) {

      return;

    }

    if (lastMessage.current === message) {

      return;

    }

    lastMessage.current = message;

    void showFinoraDialog({

      kind,

      heading,

      message,

      confirmLabel:"OK",

      showCancel:false,

      dismissible:false

    });

  },[message,heading,kind]);

}

import { usePaisaruleSettingsCloud } from "./usePaisaruleSettingsCloud.D521";
import { readVerifiedCloudOwnerSession as readPaisaruleOwnerProfileSession } from "../../storage/adapters/paisaruleCloudCustomerTransport.D521";
import { getBusinessContext as getPaisaruleOwnerProfileContext } from "../../services/business/businessContextService";
import type { ComponentProps } from "react";
import { useEffect, useRef, useState } from "react";
import {
  getBusinessContext,
} from "../../services/business/businessContextService";
import {
  loadFinoraServerSettingsIdentity,
} from "../../services/business/finoraServerSettingsIdentity";

import BusinessSettingsForm from "./business/BusinessSettingsForm";
import BranchSettingsForm from "./branch/BranchSettingsForm";
import BusinessOwnerProfileForm from "./owner/BusinessOwnerProfileForm";
import { PaisaruleCloudNumberingSettings } from "./PaisaruleCloudNumberingSettings.D521";



type Section =
  | "business"
  | "branch"
  | "business-owner"
  | "numbering-series"
  | "gold-storage"
  | "subscription";

type BusinessProps =
  ComponentProps<typeof BusinessSettingsForm>;

type BranchProps =
  ComponentProps<typeof BranchSettingsForm>;

type OwnerProps =
  ComponentProps<typeof BusinessOwnerProfileForm>;

// Display-only drafts. Never stored in authStore,
// BusinessContext, StorageManager or any database.

const blankIdentity = {
  ownerId: "",
  businessId: "",
  branchId: "",
  businessName: "",
  branchName: "",
  storageMode: "CLOUD",
};

const unavailableOwnerDisplay = {
  ownerId: "",
  businessId: "",
  branchId: "",
  userId: "",
  username: "",
  ownerName: "",
  fullName: "",
  name: "",
  email: "",
  phone: "",
};

function BusinessPreview({
  cloudBinding,
}: {
  cloudBinding?: string;
}) {

  const [identity, setIdentity] =
    useState<BusinessProps["identity"]>(
      { ...blankIdentity, storageMode: "CLOUD" }
    );

  const [draft, setDraft] =
    useState({
      businessId: "",
      address: "",
      phone: "",
      email: "",
      gst: "",
      currency: "INR",
      timeZone: "Asia/Kolkata",
      createdAt: "",
      updatedAt: "",
    });

  const [notice, setNotice] = useState(
    "Verifying PAISARULE Business Identity."
  );

  const cloud = usePaisaruleSettingsCloud(
    "BUSINESS",cloudBinding
  );

  useSettingsResultPopup(
    notice || cloud.notice,
    "Business Settings"
  );

  useEffect(() => {

    const loaded = cloud.data;

    if (!loaded) return;

    setDraft(previous => ({
      ...previous,
      businessId: String(loaded.businessId),
      address: String(loaded.address),
      phone: String(loaded.phone),
      email: String(loaded.email),
      gst: String(loaded.gst),
      createdAt: String(loaded.createdAt ?? ""),
      updatedAt: String(loaded.updatedAt ?? ""),
    }));

  },[cloud.data]);

  useEffect(() => {

    let active = true;

    setIdentity({
      ...blankIdentity,
      storageMode: "CLOUD",
    });

    async function loadIdentity() {

      const context = getBusinessContext();

      const ownerId = context?.ownerId;
      const businessId = context?.businessId;
      const branchId = context?.branchId;

      if (
        !ownerId ||
        !businessId ||
        !branchId ||
        !cloudBinding
      ) {
        if (active) {
          setNotice(
            "Authenticated PAISARULE identity unavailable."
          );
        }
        return;
      }

      try {

        const result =
          await loadFinoraServerSettingsIdentity({
            ownerId,
            businessId,
            branchId,
          });

        if (!result.success) {
          throw new Error(
            "CLOUD_SETTINGS_IDENTITY_UNAVAILABLE"
          );
        }

        const verified = result.data;

        if (!active) return;

        const current = getBusinessContext();

        if (
          current?.ownerId !== ownerId ||
          current?.businessId !== businessId ||
          current?.branchId !== branchId
        ) {
          throw new Error("CLOUD_CONTEXT_CHANGED");
        }

        const businessName =
          typeof verified.businessName === "string"
            ? verified.businessName.trim()
            : "";

        const branchName =
          typeof verified.branchName === "string"
            ? verified.branchName.trim()
            : "";

        setIdentity({
          ownerId,
          businessId,
          branchId,
          businessName,
          branchName,
          storageMode: "CLOUD",
        });

        setDraft(previous => ({
          ...previous,
          businessId,
        }));

        setNotice("");

      } catch (error: unknown) {
        if (active) {
          const allowedCodes = [
            "CLOUD_CONTEXT_CHANGED",
            "CLOUD_SESSION_SCOPE_CHANGED",
            "CLOUD_SESSION_INVALID",
            "INVALID_CLOUD_RESPONSE",
          ];

          const diagnostic =
            error instanceof Error &&
            allowedCodes.includes(error.message)
              ? error.message
              : "CLOUD_IDENTITY_READ_FAILED";

          setIdentity({
            ...blankIdentity,
            storageMode: "CLOUD",
          });

          setNotice(
             "PAISARULE identity could not be verified. (" + diagnostic + ")"
          );
        }
      }
    }

    void loadIdentity();

    return () => {
      active = false;
    };

  }, [cloudBinding]);

  return (
    <section className="finora-settings-section finora-settings-business-section">

            {notice === "Verifying PAISARULE Business Identity." && (
        <p role="status">{notice}</p>
      )}

      <BusinessSettingsForm
        identity={identity}
        settings={draft as BusinessProps["settings"]}
        disabled={!cloud.ready || !identity.businessId}
        saving={cloud.saving}
        onFieldChange={(field, value) => {
          setDraft(previous => ({
            ...previous,
            [field]: value,
          }));
        }}
        onSubmit={() => {

          if (!identity.businessId || !cloud.ready) {
            return;
          }

          setNotice("");

          void cloud.save({
            address: draft.address,
            phone: draft.phone,
            email: draft.email,
            gst: draft.gst,
          });

        }}
      />

    </section>
  );
}
function BranchPreview({ cloudBinding }: { cloudBinding?: string }) {

  const draft = {
    businessId: "",
    branchId: "",
    address: "",
    phone: "",
    email: "",
    officePhotos: [],
    createdAt: "",
    updatedAt: "",
  };

  return (
    <section className="finora-settings-section finora-settings-branch-section">
      <PaisaruleBranchPhotosDraft cloudBinding={cloudBinding}
        identity={blankIdentity as BranchProps["identity"]}
        settings={draft as BranchProps["settings"]}
        disabled={true}
        saving={false}
        onFieldChange={() => undefined}
        onPhotosChange={() => undefined}
        onPhotoError={() => undefined}
        onSubmit={() => undefined}
      />
    </section>
  );
}

function OwnerPreview({ cloudBinding }: { cloudBinding?: string }) {

  const draft = {
    userId: "",
    ownerId: "",
    businessId: "",
    branchId: "",
    phone: "",
    email: "",
    ownerPhotos: [],
    createdAt: "",
    updatedAt: "",
  };

  return (
    <section className="finora-settings-section finora-settings-owner-section">
      <PaisaruleOwnerProfileDraft cloudBinding={cloudBinding}
        session={unavailableOwnerDisplay as unknown as OwnerProps["session"]}
        profile={draft as OwnerProps["profile"]}
        disabled={true}
        saving={false}
        onFieldChange={() => undefined}
        onPhotosChange={() => undefined}
        onPhotoError={() => undefined}
        onSubmit={() => undefined}
      />
    </section>
  );
}

function NumberingPreview({
  cloudBinding,
}:{
  cloudBinding?: string;
}) {
  return (
    <section className="finora-settings-section">
      <PaisaruleCloudNumberingSettings
        key={cloudBinding ?? "unavailable"}
        cloudBinding={cloudBinding}
      />
    </section>
  );
}

export default function PaisaruleSettingsPreview({
  section,
  cloudBinding,
}: {
  section: Section;
  cloudBinding?: string;
}) {

  return (
    <>


      {section === "business" && <BusinessPreview cloudBinding={cloudBinding} />}

      {section === "branch" && <BranchPreview cloudBinding={cloudBinding} />}

      {section === "business-owner" && <OwnerPreview cloudBinding={cloudBinding} />}

      {section === "numbering-series" && <NumberingPreview cloudBinding={cloudBinding} />}

      {section === "gold-storage" && (
        <section className="finora-settings-section">
          <h2>Gold Storage Settings</h2>
          <p role="status">
            Cloud Gold Storage integration is pending.
            Existing Gold Storage records are preserved.
            Configuration changes are currently unavailable.
          </p>
        </section>
      )}

      {section === "subscription" && (
        <section className="finora-settings-section">
          <h2>Subscription</h2>
          <p role="status">
            Subscription integration is currently deferred.
            No payment or subscription changes are available
            from this page.
          </p>
        </section>
      )}
    </>
  );
}

function PaisaruleBranchPhotosDraft(
  props: ComponentProps<typeof BranchSettingsForm> & {
    cloudBinding?: string;
  }
) {

  const [photos, setPhotos] =
    useState<string[]>([]);

  const cloud = usePaisaruleSettingsCloud(
    "BRANCH",props.cloudBinding
  );

  useEffect(() => {

    if (cloud.data) {
      setPhotos(
        cloud.data.officePhotos as string[]
      );
    } else {
      setPhotos([]);
    }

  },[cloud.data]);

  const [notice, setNotice] =
    useState("");

  useSettingsResultPopup(
    notice || cloud.notice,
    "Branch Settings",
    notice ? "warning" : "error"
  );

  return (
    <>


      <BranchSettingsForm
        {...props}
        settings={{
          ...props.settings,
          businessId: String(cloud.data?.businessId ?? ""),
          branchId: String(cloud.data?.branchId ?? ""),
          officePhotos: photos,
        }}
        disabled={!cloud.ready}
        saving={cloud.saving}
        onFieldChange={() => undefined}
        onPhotosChange={(value) => {
          setPhotos(value);
          setNotice("");
        }}
        onPhotoError={(message) => {
          setNotice(message);
        }}
        onSubmit={() => {

          setNotice("");

          void cloud.save({
            officePhotos: photos,
          });

        }}
      />
    </>
  );
}

function PaisaruleOwnerProfileDraft(
  props: ComponentProps<typeof BusinessOwnerProfileForm> & {
    cloudBinding?: string;
  }
) {

  const [identity,setIdentity] = useState<{
    userId: string;
    username: string;
    fullName: string;
    ownerId: string;
    businessId: string;
    branchId: string;
  } | null>(null);

  const cloud = usePaisaruleSettingsCloud(
    "OWNER",props.cloudBinding
  );

  useEffect(() => {

    if(cloud.data) {
      setPhotos(
        cloud.data.ownerPhotos as string[]
      );
    } else {
      setPhotos([]);
    }

  },[cloud.data]);

  const [photos,setPhotos] =
    useState<string[]>([]);

  const [notice,setNotice] =
    useState("");

  useSettingsResultPopup(
    notice || cloud.notice,
    "Business Owner Settings",
    notice ? "warning" : "error"
  );

  useEffect(() => {

    let active = true;

    setIdentity(null);
    setPhotos([]);
    setNotice("");

    const context =
      getPaisaruleOwnerProfileContext();

    const binding =
      props.cloudBinding;

    if (
      !context ||
      !binding ||
      context.dataContext !== "REAL" ||
      !context.ownerId ||
      !context.businessId ||
      !context.branchId
    ) {

      setNotice(
        "Authenticated owner identity unavailable."
      );

      return;
    }

    const scope = {
      ownerId: context.ownerId,
      businessId: context.businessId,
      branchId: context.branchId,
      binding,
    };

    void (async () => {

      try {

        const verified =
          await readPaisaruleOwnerProfileSession(scope);

        const current =
          getPaisaruleOwnerProfileContext();

        if (
          !active ||
          current?.ownerId !== scope.ownerId ||
          current?.businessId !== scope.businessId ||
          current?.branchId !== scope.branchId
        ) {
          return;
        }

        function validName(
          value: unknown
        ): string {

          if (
            typeof value !== "string" ||
            !value.trim() ||
            value.length > 256 ||
            /[\u0000-\u001f\u007f]/.test(value)
          ) {
            throw new Error(
              "OWNER_IDENTITY_INVALID"
            );
          }

          return value.trim();
        }

        const username =
          validName(verified.username);

        const fullName =
          validName(verified.ownerName);

        // Never substitute ownerId for an
        // independently unverified User ID.
        const userId =
          typeof verified.userId === "string" &&
          /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
            verified.userId
          )
            ? verified.userId
            : "";

        setIdentity({
          userId,
          username,
          fullName,
          ownerId: scope.ownerId,
          businessId: scope.businessId,
          branchId: scope.branchId,
        });

        setNotice("");

      } catch {

        if(active) {

          setIdentity(null);

          setNotice(
            "Authenticated owner identity could not be verified."
          );
        }
      }

    })();

    return () => {
      active = false;
    };

  },[props.cloudBinding]);

  const displaySession = {
    ...props.session,
    userId: identity?.userId ?? "",
    username: identity?.username ?? "",
    fullName: identity?.fullName ?? "",
    name: identity?.fullName ?? "",
    ownerId: identity?.ownerId ?? "",
    businessId: identity?.businessId ?? "",
    branchId: identity?.branchId ?? "",
    role: identity ? "OWNER" : "",
  } as unknown as ComponentProps<
    typeof BusinessOwnerProfileForm
  >["session"];

  return (
    <>


      <BusinessOwnerProfileForm
        {...props}
        session={displaySession}
        profile={{
          ...props.profile,
          userId: identity?.userId ?? "",
          ownerId: identity?.ownerId ?? "",
          businessId: identity?.businessId ?? "",
          branchId: identity?.branchId ?? "",
          ownerPhotos: photos,
        }}
        disabled={!identity || !cloud.ready}
        saving={cloud.saving}
        onFieldChange={() => undefined}
        onPhotosChange={(value) => {

          if (!identity) {
            return;
          }

          setPhotos(value);
          setNotice("");
        }}
        onPhotoError={(message) => {
          setNotice(message);
        }}
        onSubmit={() => {

          if (!identity || !cloud.ready) {
            return;
          }

          setNotice("");

          void cloud.save({
            ownerPhotos: photos,
          });

        }}
      />
    </>
  );
}
