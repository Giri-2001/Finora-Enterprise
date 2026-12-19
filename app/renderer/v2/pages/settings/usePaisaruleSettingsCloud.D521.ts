import {
  showFinoraDialog,
} from "../../components/common/dialog/finoraDialog.service";

import {
  useEffect,
  useRef,
  useState,
} from "react";

import {
  createAuthenticatedSettings,
} from "../../storage/adapters/paisaruleAuthenticatedSettings.D521";

import type {
  BusinessSettingsInput,
  BranchSettingsInput,
  OwnerSettingsInput,
  NumberingSettingsInput,
} from "../../storage/adapters/paisaruleCloudSettingsTransport.D521";

type Section = "BUSINESS" | "BRANCH" | "OWNER";

type Inputs = {
  BUSINESS: BusinessSettingsInput;
  BRANCH: BranchSettingsInput;
  OWNER: OwnerSettingsInput;
  NUMBERING: NumberingSettingsInput;
};

type Data = Record<string,unknown>;

type Client = ReturnType<
  typeof createAuthenticatedSettings
>;

function errorMessage(error:unknown):string {

  if (
    error instanceof Error &&
    error.message === "SETTINGS_REVISION_CONFLICT"
  ) {

    return "Settings changed elsewhere. Reopen this page before saving.";

  }

  if (
    error instanceof Error &&
    error.message === "OWNER_WRITE_NOT_AUTHORIZED"
  ) {

    return "Your account does not currently have permission to save.";

  }

  return "Cloud operation could not be confirmed. Your changes have not been confirmed as saved.";

}

export function usePaisaruleSettingsCloud<
  S extends Section
>(
  section:S,
  cloudBinding:string | undefined
) {

  const clientRef = useRef<Client | null>(null);

  const generation = useRef(0);

  const busy = useRef(false);

  const revisionRef = useRef<number | null>(null);

  const [data,setData] =
    useState<Data | null>(null);

  const [ready,setReady] =
    useState(false);

  const [saving,setSaving] =
    useState(false);

  const [notice,setNotice] =
    useState("");

  const [loadedBinding,setLoadedBinding] =
    useState<string | undefined>(undefined);

  useEffect(()=>{

    const current = ++generation.current;

    let client:Client | null = null;

    setReady(false);
    setSaving(false);
    setData(null);
    setLoadedBinding(undefined);
    setNotice("");

    busy.current = false;
    revisionRef.current = null;

    async function load() {

      try {

        client = createAuthenticatedSettings(
          cloudBinding
        );

        clientRef.current = client;

        const result =
          await client.read(section);

        if (
          current !== generation.current
        ) {
          return;
        }

        const revision = result.revision;

        if(
          typeof revision !== "number" ||
          !Number.isSafeInteger(revision) ||
          revision < 0
        ) {
          throw Error("INVALID_SETTINGS_REVISION");
        }

        revisionRef.current = revision;

        setData(result);
        setLoadedBinding(cloudBinding);
        setReady(true);

      } catch(error) {

        if (
          current === generation.current
        ) {

          setNotice(errorMessage(error));

        }

      }

    }

    void load();

    return ()=>{

      generation.current++;

      client?.dispose();

      clientRef.current = null;

      busy.current = false;
      revisionRef.current = null;

    };

  },[section,cloudBinding]);

  const available =
    ready &&
    loadedBinding === cloudBinding;

  async function save(
    input:Omit<Inputs[S],"revision">
  ):Promise<boolean> {

    const client = clientRef.current;

    if(
      !available ||
      !client ||
      !data ||
      busy.current
    ) {
      return false;
    }

    const revision = revisionRef.current;

    if(
      typeof revision !== "number" ||
      !Number.isSafeInteger(revision) ||
      revision < 0 ||
      data.revision !== revision
    ) {
      return false;
    }

    const current = generation.current;

    busy.current = true;

    setSaving(true);
    setNotice("");

    try {

      const payload = {
        ...input,
        revision
      } as Inputs[S];

      const result =
        await client.save(section,payload);

      if (
        current !== generation.current
      ) {
        return false;
      }

      const savedRevision = result.revision;

      if(
        typeof savedRevision !== "number" ||
        !Number.isSafeInteger(savedRevision) ||
        savedRevision !== revision + 1
      ) {

        throw Error(
          "SETTINGS_SAVE_CONFIRMATION_MISMATCH"
        );

      }

      revisionRef.current = savedRevision;

      setData(result);

      setNotice("");

      void showFinoraDialog({

        kind:"success",

        heading:
          revision === 0
            ? "Saved Successfully"
            : "Updated Successfully",

        message:
          section === "BUSINESS"
            ? "Business details saved successfully."
            : section === "BRANCH"
              ? "Branch settings saved successfully."
              : "Owner profile saved successfully.",

        confirmLabel:"OK",

        showCancel:false

      });

      return true;

    } catch(error) {

      if (
        current === generation.current
      ) {

        setNotice("");

        void showFinoraDialog({

          kind:"error",

          heading:"Settings Save Not Confirmed",

          message:errorMessage(error),

          confirmLabel:"OK",

          showCancel:false

        });

      }

      return false;

    } finally {

      if(
        current === generation.current
      ) {

        busy.current = false;

        setSaving(false);

      }

    }

  }

  return {

    data:available ? data : null,

    ready:available,

    saving,

    notice,

    setNotice,

    save

  };

}