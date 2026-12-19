import { PaisaruleCloudGoldSettings } from "./PaisaruleCloudGoldSettings.R199";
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
import {
  isNativeSettingsPlatform,
  readVerifiedSettingsOwnerSession as readPaisaruleOwnerProfileSession,
} from "../../storage/adapters/paisaruleNativeSettingsTransport.R199";
import { getBusinessContext as getPaisaruleOwnerProfileContext } from "../../services/business/businessContextService";
import type { ComponentProps } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

  useLayoutEffect(() => {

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

        // PAISARULE R199S36A:
        // Use the already verified Native Owner session.
        // Never fall back to legacy USB identity.

        const verified = await (async () => {

          if (!isNativeSettingsPlatform()) {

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

            return result.data;
          }

          if (
            context?.dataContext !== "REAL" ||
            !/^[a-f0-9]{64}$/i.test(cloudBinding)
          ) {
            throw new Error("CLOUD_SESSION_INVALID");
          }

          const session =
            await readPaisaruleOwnerProfileSession({
              ownerId,
              businessId,
              branchId,
              binding: cloudBinding,
            });

          if (
            session.ownerId !== ownerId ||
            session.businessId !== businessId ||
            session.branchId !== branchId ||
            session.binding !== cloudBinding
          ) {
            throw new Error("CLOUD_SESSION_SCOPE_CHANGED");
          }

          function verifiedName(value: unknown): string {

            if (
              typeof value !== "string" ||
              !value.trim() ||
              value.length > 256 ||
              /[\u0000-\u001f\u007f]/.test(value)
            ) {
              throw new Error("CLOUD_SESSION_INVALID");
            }

            return value.trim();
          }

          return {
            businessName: verifiedName(session.businessName),
            branchName: verifiedName(session.branchName),
          };

        })();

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

  const [identity, setIdentity] =
    useState<BranchProps["identity"]>(
      { ...blankIdentity, storageMode: "CLOUD" } as BranchProps["identity"]
    );

  const [notice, setNotice] = useState("");

  useSettingsResultPopup(
    notice,
    "Branch Settings"
  );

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

        // PAISARULE R199S36A:
        // Use the already verified Native Owner session.
        // Never fall back to legacy USB identity.

        const verified = await (async () => {

          if (!isNativeSettingsPlatform()) {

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

            return result.data;
          }

          if (
            context?.dataContext !== "REAL" ||
            !/^[a-f0-9]{64}$/i.test(cloudBinding)
          ) {
            throw new Error("CLOUD_SESSION_INVALID");
          }

          const session =
            await readPaisaruleOwnerProfileSession({
              ownerId,
              businessId,
              branchId,
              binding: cloudBinding,
            });

          if (
            session.ownerId !== ownerId ||
            session.businessId !== businessId ||
            session.branchId !== branchId ||
            session.binding !== cloudBinding
          ) {
            throw new Error("CLOUD_SESSION_SCOPE_CHANGED");
          }

          function verifiedName(value: unknown): string {

            if (
              typeof value !== "string" ||
              !value.trim() ||
              value.length > 256 ||
              /[\u0000-\u001f\u007f]/.test(value)
            ) {
              throw new Error("CLOUD_SESSION_INVALID");
            }

            return value.trim();
          }

          return {
            businessName: verifiedName(session.businessName),
            branchName: verifiedName(session.branchName),
          };

        })();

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
        identity={identity}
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


      {section === "business" && <BusinessPreview key={cloudBinding ?? "unavailable"} cloudBinding={cloudBinding} />}

      {section === "branch" && <BranchPreview key={cloudBinding ?? "unavailable"} cloudBinding={cloudBinding} />}

      {section === "business-owner" && <OwnerPreview key={cloudBinding ?? "unavailable"} cloudBinding={cloudBinding} />}

      {section === "numbering-series" && <NumberingPreview cloudBinding={cloudBinding} />}

      {section === "gold-storage" && (
        typeof cloudBinding === "string" &&
        /^[a-f0-9]{64}$/i.test(cloudBinding)
          ? (
            <PaisaruleCloudGoldSettings
              key={cloudBinding}
              cloudBinding={cloudBinding}
            />
          )
          : (
            <section className="finora-settings-section">
              <h2>Gold Storage Settings</h2>
              <p role="status">
                Authenticated Cloud session unavailable.
                Please sign in again.
              </p>
            </section>
          )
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


type ContactCloudSnapshot =
  Record<string,unknown> | null;

type ContactFields = {
  address: string;
  phone: string;
  email: string;
};

type ContactPhotoDraft = {
  source: ContactCloudSnapshot;
  contacts: ContactFields;
  photos: string[];
};

function readContactPhotoDraft(
  data: ContactCloudSnapshot,
  section: "BRANCH" | "OWNER"
): ContactPhotoDraft | null {

  if (!data) return null;

  const contacts: ContactFields = {
    address:"",
    phone:"",
    email:""
  };

  const photos = data[
    section === "BRANCH"
      ? "officePhotos"
      : "ownerPhotos"
  ];

  const limit = section === "BRANCH" ? 3 : 2;

  if (
    !Array.isArray(photos) ||
    photos.length > limit ||
    !photos.every(
      value => typeof value === "string"
    )
  ) return null;

  const revision = data.revision;

  if (
    typeof revision !== "number" ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) return null;

  return {
    source:data,
    contacts,
    photos:photos.slice()
  };
}

function useContactPhotoDraft(
  data: ContactCloudSnapshot,
  section: "BRANCH" | "OWNER"
) {

  const [edited,setEdited] =
    useState<ContactPhotoDraft | null>(null);

  const committedSnapshot =
    useRef<ContactCloudSnapshot>(null);

  useLayoutEffect(() => {

    committedSnapshot.current = data;

    return () => {

      committedSnapshot.current = null;
    };

  },[data,section]);

  const current = readContactPhotoDraft(
    data,section
  );

  const draft =
    current && edited?.source === data
      ? edited
      : current;

  function changeField(
    field: keyof ContactFields,
    value:string
  ) {

    if (
      !current ||
      committedSnapshot.current !== data ||
      (section === "OWNER" && field === "address")
    ) return;

    setEdited(previous => {

      if (committedSnapshot.current !== data) {
        return previous;
      }

      const base =
        previous?.source === data
          ? previous
          : current;

      return {
        ...base,
        contacts:{
          ...base.contacts,
          [field]:value
        }
      };
    });
  }

  function changePhotos(value:string[]) {

    if (
      !current ||
      committedSnapshot.current !== data
    ) return;

    const photoSnapshot = value.slice();

    setEdited(previous => {

      if (committedSnapshot.current !== data) {
        return previous;
      }

      const base =
        previous?.source === data
          ? previous
          : current;

      return {
        ...base,
        photos:photoSnapshot
      };
    });
  }

  return {
    draft,
    changeField,
    changePhotos
  };
}

function contactScopeMatches(
  identity:{
    ownerId:string;
    businessId:string;
    branchId:string;
  } | null,
  data:ContactCloudSnapshot
):boolean {

  const context = getBusinessContext();

  return Boolean(
    identity &&
    data &&
    context?.dataContext === "REAL" &&
    identity.ownerId &&
    identity.businessId &&
    identity.branchId &&
    identity.ownerId === context.ownerId &&
    identity.businessId === context.businessId &&
    identity.branchId === context.branchId &&
    data.businessId === identity.businessId &&
    data.branchId === identity.branchId
  );
}

function PaisaruleBranchPhotosDraft(
  props: ComponentProps<typeof BranchSettingsForm> & {
    cloudBinding?: string;
  }
) {

  const cloud = usePaisaruleSettingsCloud(
    "BRANCH",props.cloudBinding
  );

  const {
    draft,changeField,changePhotos
  } = useContactPhotoDraft(
    cloud.data,"BRANCH"
  );

  const canEdit =
    cloud.ready &&
    !cloud.saving &&
    draft !== null &&
    contactScopeMatches(
      props.identity,cloud.data
    );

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
          address: draft?.contacts.address ?? "",
          phone: draft?.contacts.phone ?? "",
          email: draft?.contacts.email ?? "",
          officePhotos: draft?.photos ?? [],
        }}
        disabled={!canEdit}
        saving={cloud.saving}
        onFieldChange={() => undefined}
        onPhotosChange={(value) => {
          if (!canEdit) return;
          changePhotos(value);
          setNotice("");
        }}
        onPhotoError={(message) => {
          setNotice(message);
        }}
        onSubmit={() => {

          if (
            !canEdit ||
            !draft ||
            !contactScopeMatches(
              props.identity,cloud.data
            )
          ) return;

          setNotice("");

          void cloud.save({
            officePhotos:draft.photos.slice(),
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

  const {
    draft,changeField,changePhotos
  } = useContactPhotoDraft(
    cloud.data,"OWNER"
  );

  const canEdit =
    cloud.ready &&
    !cloud.saving &&
    draft !== null &&
    contactScopeMatches(identity,cloud.data);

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
          phone: draft?.contacts.phone ?? "",
          email: draft?.contacts.email ?? "",
          ownerPhotos: draft?.photos ?? [],
        }}
        disabled={!canEdit}
        saving={cloud.saving}
        onFieldChange={() => undefined}
        onPhotosChange={(value) => {
          if (!canEdit) return;
          changePhotos(value);
          setNotice("");
        }}
        onPhotoError={(message) => {
          setNotice(message);
        }}
        onSubmit={() => {

          if (
            !canEdit ||
            !draft ||
            !contactScopeMatches(
              identity,cloud.data
            )
          ) return;

          setNotice("");

          void cloud.save({
            ownerPhotos:draft.photos.slice(),
          });

        }}
      />
    </>
  );
}
