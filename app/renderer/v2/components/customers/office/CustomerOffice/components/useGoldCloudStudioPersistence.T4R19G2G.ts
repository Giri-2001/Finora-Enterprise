/**
 * PAISARULE TASK4 T4R19-G2G
 *
 * React lifecycle for an existing verified Gold draft.
 * Reuses the authenticated Gold persistence authority.
 * No draft creation, automatic retry or final approval.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  prepareGoldCloudStudioPersistence,
  confirmInitialGoldRepaymentStep,
} from "./GoldCloudLoanStudioContract.T4R19G2F";

import type {
  GoldCloudStudioLaunchContract,
  GoldCloudStudioPersistence,
  GoldCloudStudioStep,
} from "./GoldCloudLoanStudioContract.T4R19G2F";

type Status =
  | "DISABLED"
  | "OPENING"
  | "READY"
  | "SAVING"
  | "BLOCKED";

type Snapshot = ReturnType<
  GoldCloudStudioPersistence["snapshot"]
>;

type ActivePersistence = {
  key: string;
  persistence: GoldCloudStudioPersistence;
};

export function useGoldCloudStudioPersistence(
  launch?: GoldCloudStudioLaunchContract
) {
  const activeRef =
    useRef<ActivePersistence | null>(null);

  const launchRef = useRef(launch);

  launchRef.current = launch;

  const key = launch
    ? JSON.stringify([
        launch.identity.draftId,
        launch.identity.revision,
        launch.identity.customerId,
        launch.identity.sanctionedAmount,
        launch.initialStep,
      ])
    : "";

  const [status, setStatus] = useState<Status>(
    launch ? "OPENING" : "DISABLED"
  );

  const [confirmed, setConfirmed] =
    useState<Snapshot | null>(null);

  useEffect(() => {
    let disposed = false;

    let owned:
      GoldCloudStudioPersistence | null = null;

    const currentLaunch = launchRef.current;

    setConfirmed(null);

    if (!key || !currentLaunch) {
      setStatus("DISABLED");
      return;
    }

    setStatus("OPENING");

    async function initialize() {
      try {
        const persistence =
          await prepareGoldCloudStudioPersistence(
            currentLaunch!
          );

        owned = persistence;

        if (disposed) {
          persistence.close();
          return;
        }

        const snapshot = persistence.snapshot();

        if (
          snapshot.blocked ||
          snapshot.busy ||
          snapshot.draftId !==
            currentLaunch!.identity.draftId ||
          snapshot.revision !==
            currentLaunch!.identity.revision
        ) {
          throw Error(
            "GOLD_STUDIO_OPEN_UNCONFIRMED"
          );
        }

        activeRef.current = {
          key,
          persistence,
        };

        setConfirmed(snapshot);
        setStatus("READY");

      } catch {
        owned?.close();

        if (!disposed) {
          activeRef.current = null;
          setConfirmed(null);
          setStatus("BLOCKED");
        }
      }
    }

    void initialize();

    return () => {
      disposed = true;

      if (
        activeRef.current?.persistence === owned
      ) {
        activeRef.current = null;
      }

      owned?.close();
    };

  }, [key]);

  const save = useCallback(async (
    step: GoldCloudStudioStep,
    fields: Readonly<Record<string, unknown>>
  ) => {
    const active = activeRef.current;

    if (!key || !active || active.key !== key) {
      throw Error(
        "GOLD_STUDIO_PERSISTENCE_NOT_READY"
      );
    }

    const persistence = active.persistence;

    const before = persistence.snapshot();

    if (before.busy || before.blocked) {
      throw Error(
        "GOLD_STUDIO_SAVE_NOT_ALLOWED"
      );
    }

    setStatus("SAVING");

    try {
      // PAISARULE T4R19-G2S
      // A single explicit navigation action may require
      // Step 2 confirmation before Step 3.
      // Both writes use the same authenticated instance.

      let dispatchBefore = before;

      if (
        before.currentStep === 1 &&
        (step === 2 || step === 3)
      ) {
        const currentLaunch = launchRef.current;

        if (
          !currentLaunch ||
          currentLaunch.identity.draftId !== before.draftId
        ) {
          throw Error("GOLD_INITIAL_LAUNCH_CHANGED");
        }

        const initial =
          await confirmInitialGoldRepaymentStep(
            persistence,
            currentLaunch.identity,
            fields
          );

        if (activeRef.current !== active) {
          throw Error("GOLD_INITIAL_LIFECYCLE_CHANGED");
        }

        if (
          initial.draftId !== before.draftId ||
          initial.revision <= before.revision ||
          initial.currentStep !== 2 ||
          initial.blocked ||
          initial.busy
        ) {
          throw Error("GOLD_INITIAL_CONFIRMATION_FAILED");
        }

        if (step === 2) {
          setConfirmed(initial);
          setStatus("READY");
          return initial;
        }

        dispatchBefore = initial;
      }

      if (
        activeRef.current !== active ||
        step < dispatchBefore.currentStep ||
        step > dispatchBefore.currentStep + 1
      ) {
        throw Error("GOLD_STEP_SEQUENCE_INVALID");
      }

      const saved = await persistence.save(
        step,
        fields
      );

      if (activeRef.current !== active) {
        throw Error(
          "GOLD_STUDIO_LIFECYCLE_CHANGED"
        );
      }

      const after = persistence.snapshot();

      if (
        after.draftId !== before.draftId ||
        after.draftId !== saved.draftId ||
        after.revision !== saved.revision ||
        after.revision <= dispatchBefore.revision ||
        after.currentStep !== step ||
        after.blocked ||
        after.busy
      ) {
        throw Error(
          "GOLD_STUDIO_SAVE_NOT_CONFIRMED"
        );
      }

      setConfirmed(after);
      setStatus("READY");

      return after;

    } catch (error) {
      if (activeRef.current === active) {
        activeRef.current = null;

        persistence.close();

        setConfirmed(null);
        setStatus("BLOCKED");
      }

      // Never automatically repeat an uncertain save.
      throw error;
    }

  }, [key]);

  const ready =
    !!key &&
    status === "READY" &&
    activeRef.current?.key === key &&
    confirmed !== null;

  return {
    enabled: !!key,
    ready,
    status,
    confirmed: ready ? confirmed : null,
    save,
  };
}