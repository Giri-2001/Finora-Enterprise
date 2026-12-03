import {
  showFinoraDialog,
} from "../../components/common/dialog/finoraDialog.service";

import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import {
  createAuthenticatedSettings,
} from "../../storage/adapters/paisaruleAuthenticatedSettings.D521";

import {
  parsePermanentSeriesInput,
} from "../../storage/adapters/paisaruleCloudSettingsTransport.D521";

import {
  formatCustomerId,
} from "../../utils/numbering/numbering.formatter";

import NumberingSeriesSettingsForm
  from "./numbering/NumberingSeriesSettingsForm";

import SettingsFeedback
  from "./components/SettingsFeedback";

import type {
  SettingsFeedbackMessage,
} from "./components/SettingsFeedback.types";

import {
  startFinoraProcessing,
  stopFinoraProcessing,
} from "../../components/common/feedback/finoraProcessing.service";

type FormProps = ComponentProps<
  typeof NumberingSeriesSettingsForm
>;

type Configuration = NonNullable<
  FormProps["configuration"]
>;

type SetupPreview = NonNullable<
  FormProps["setupPreview"]
>;

type NextPreview = NonNullable<
  FormProps["nextPreview"]
>;

type Client = ReturnType<
  typeof createAuthenticatedSettings
>;

type Data = Record<string,unknown>;

function object(value:unknown):Data {

  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {

    throw Error("INVALID_NUMBERING_CONFIGURATION");

  }

  return value as Data;

}

function requiredText(value:unknown):string {

  if (
    typeof value !== "string" ||
    !value.trim()
  ) {

    throw Error("NUMBERING_PROVISIONING_UNAVAILABLE");

  }

  return value;

}

function customerNumber(value:unknown):number {

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 999999
  ) {

    throw Error("INVALID_CUSTOMER_NUMBER");

  }

  return value;

}

function errorFeedback(
  error:unknown
):SettingsFeedbackMessage {

  const code =
    error instanceof Error
      ? error.message
      : "";

  if (
    code === "OWNER_WRITE_NOT_AUTHORIZED"
  ) {

    return {

      kind:"danger",

      title:"Customer Series Not Locked",

      message:
        "Your account does not currently have permission to save."

    };

  }

  if (
    code === "CUSTOMER_SERIES_ALREADY_LOCKED"
  ) {

    return {

      kind:"warning",

      title:"Customer Series Already Locked",

      message:
        "Reopen this page to view the permanently locked Customer Series."

    };

  }

  return {

    kind:"danger",

    title:"Customer Series Error",

    message:
      "Cloud Numbering could not be confirmed. Reopen this page to check the saved state."

  };

}

function readConfiguration(
  data:Data
):Configuration | null {

  if (data.status === "UNCONFIGURED") {

    const codes = object(data.provisioning);

    requiredText(codes.businessCode);

    requiredText(codes.branchCode);

    return null;

  }

  if (data.status !== "LOCKED") {

    throw Error("INVALID_NUMBERING_STATUS");

  }

  const stored =
    object(data.configuration);

  const number =
    customerNumber(
      stored.startingCustomerNumber
    );

  if (number > 991000) {

    throw Error("INVALID_STARTING_NUMBER");

  }

  if (stored.status !== "LOCKED") {

    throw Error("INVALID_LOCKED_CONFIGURATION");

  }

  requiredText(stored.businessCode);

  requiredText(stored.branchCode);

  if (stored.nextCustomerNumber !== null) {

    customerNumber(
      stored.nextCustomerNumber
    );

  }

  return stored as unknown as Configuration;

}

export function PaisaruleCloudNumberingSettings({

  cloudBinding,

}:{

  cloudBinding?:string;

}) {

  const clientRef =
    useRef<Client | null>(null);

  const generation = useRef(0);

  const busy = useRef(false);

  const [data,setData] =
    useState<Data | null>(null);

  const [starting,setStarting] =
    useState("");

  const [ready,setReady] =
    useState(false);

  const [saving,setSaving] =
    useState(false);



  const [feedback,setFeedback] =
    useState<SettingsFeedbackMessage | null>(null);

  const [loadedBinding,setLoadedBinding] =
    useState<string | undefined>(undefined);

  useEffect(() => {

    if (!feedback) return;

    const result = feedback;

    setFeedback(null);

    void showFinoraDialog({

      kind:
        result.kind === "danger"
          ? "error"
          : result.kind === "warning"
            ? "warning"
            : result.kind === "success"
              ? "success"
              : "info",

      heading:result.title,

      message:result.message,

      confirmLabel:"OK",

      showCancel:false,

      dismissible:false

    });

  },[feedback]);

  function applyResult(result:Data):void {

    const configuration =
      readConfiguration(result);

    setStarting(
      configuration
        ? String(
            configuration.startingCustomerNumber
          ).padStart(6,"0")
        : ""
    );

    setData(result);

  }

  useEffect(()=>{

    const current = ++generation.current;

    let client:Client | null = null;

    setData(null);
    setStarting("");
    setReady(false);
    setSaving(false);
    setFeedback(null);
    setLoadedBinding(undefined);

    busy.current = false;

    async function load(){

      try {

        client =
          createAuthenticatedSettings(
            cloudBinding
          );

        clientRef.current = client;

        const result =
          await client.read("NUMBERING");

        if (
          current !== generation.current
        ) {
          return;
        }

        applyResult(result);

        setLoadedBinding(cloudBinding);

        setReady(true);

      } catch(error) {

        if (
          current === generation.current
        ) {

          setFeedback(
            errorFeedback(error)
          );

        }

      }

    }

    void load();

    return ()=>{

      generation.current++;

      client?.dispose();

      clientRef.current = null;

      busy.current = false;

    };

  },[cloudBinding]);

  const available =
    ready &&
    loadedBinding === cloudBinding &&
    data !== null;

  let configuration:Configuration | null =
    null;

  let setupPreview:SetupPreview | null =
    null;

  let nextPreview:NextPreview | null =
    null;

  let invalidProjection = false;

  if (available && data) {

    try {

      configuration =
        readConfiguration(data);

      if (configuration) {

        const stored =
          object(data.configuration);

        if (stored.nextCustomerNumber !== null) {

          const number =
            customerNumber(
              stored.nextCustomerNumber
            );

          nextPreview = {

            customerNumber:number,

            customerId:formatCustomerId(
              configuration.businessCode,
              configuration.branchCode,
              number
            )

          };

        }

      } else if (
        /^[0-9]{6}$/.test(starting) &&
        Number(starting) >= 1 &&
        Number(starting) <= 991000
      ) {

        const number =
          parsePermanentSeriesInput(
            starting
          );

        const provisioned =
          object(data.provisioning);

        const businessCode =
          requiredText(
            provisioned.businessCode
          );

        const branchCode =
          requiredText(
            provisioned.branchCode
          );

        setupPreview = {

          businessCode,

          branchCode,

          customerNumber:number,

          customerId:formatCustomerId(
            businessCode,
            branchCode,
            number
          )

        };

      }

    } catch {

      invalidProjection = true;

      setupPreview = null;

      nextPreview = null;

    }

  }

  async function save():Promise<void> {

    const client = clientRef.current;

    if (
      !available ||
      !client ||
      !setupPreview ||
      configuration ||
      invalidProjection ||
      busy.current
    ) {

      return;

    }

    const number =
      parsePermanentSeriesInput(starting);

    const confirmedNumber = starting;

    const current = generation.current;

    busy.current = true;

    setSaving(true);

    setFeedback(null);

    let processingId:
      ReturnType<typeof startFinoraProcessing> | undefined;

    let resultDialog:
      Parameters<typeof showFinoraDialog>[0] | null = null;

    try {

      const confirmed = await showFinoraDialog({

        kind:"confirm",

        heading:"Confirm Permanent Customer Series",

        message:
          "Starting Customer Number: " +
          confirmedNumber +
          "\n\nThis starting number cannot be changed after saving.",

        confirmLabel:"Confirm",

        cancelLabel:"Cancel",

        showCancel:true,

        dismissible:false

      });

      // Cancel or an obsolete component must
      // never issue the permanent Save request.

      if (
        !confirmed ||
        current !== generation.current
      ) {

        return;

      }

      await client.readVerifiedScope();

      if (current !== generation.current) {

        return;

      }

      processingId =
        startFinoraProcessing(
          "Locking Customer Series..."
        );

      const result =
        await client.save("NUMBERING",{

          startingCustomerNumber:number

        });

      if (current !== generation.current) {

        return;

      }

      const stored =
        readConfiguration(result);

      if (
        !stored ||
        stored.startingCustomerNumber !== number
      ) {

        throw Error(
          "SERIES_SAVE_CONFIRMATION_MISMATCH"
        );

      }

      applyResult(result);

      resultDialog = {

        kind:"success",

        heading:"Customer Series Locked",

        message:
          "The starting Customer number is now permanently locked for this branch.",

        confirmLabel:"OK",

        showCancel:false

      };

    } catch(error) {

      if (current === generation.current) {

        // The operation may have committed before
        // a network error. Reload before retry.

        setReady(false);

        const failure =
          errorFeedback(error);

        resultDialog = {

          kind:
            failure.kind === "warning"
              ? "warning"
              : "error",

          heading:failure.title,

          message:failure.message,

          confirmLabel:"OK",

          showCancel:false

        };

      }

    } finally {

      if (processingId !== undefined) {

        stopFinoraProcessing(
          processingId
        );

      }

      try {

        if (
          resultDialog &&
          current === generation.current
        ) {

          await showFinoraDialog(
            resultDialog
          );

        }

      } finally {

        if (current === generation.current) {

          busy.current = false;

          setSaving(false);

        }

      }

    }

  }

  return (

    <>

      {!ready && !feedback && !saving && (

        <SettingsFeedback

          kind="info"

          title="Checking Numbering & Series"

          message="Loading or verifying the authorized branch series."

        />

      )}



      {invalidProjection && (

        <SettingsFeedback

          kind="danger"

          title="Numbering Configuration Unavailable"

          message="The Customer Series configuration could not be verified."

        />

      )}

      {available &&
        configuration &&
        !nextPreview &&
        !invalidProjection && (

          <SettingsFeedback

            kind="warning"

            title="Customer Series Locked"

            message="No further Customer numbers are available in this series."

          />

      )}

      <NumberingSeriesSettingsForm

        configuration={configuration}

        setupPreview={setupPreview}

        nextPreview={nextPreview}

        startingCustomerNumber={
          available ? starting : ""
        }

        disabled={
          !available ||
          invalidProjection ||
          saving
        }

        saving={saving}

        onStartingCustomerNumberChange={
          (value:string)=>{

            if (
              !available ||
              configuration ||
              busy.current
            ) {

              return;

            }

            setStarting(value);

            setFeedback(null);

          }
        }

        onSubmit={()=>{
          void save();
        }}

      />

    </>

  );

}