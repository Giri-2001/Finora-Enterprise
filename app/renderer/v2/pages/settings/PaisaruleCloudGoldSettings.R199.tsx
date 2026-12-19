/**
 * PAISARULE R199S49
 *
 * Existing Gold Storage Settings UI.
 * Cloud-only persistence scoped to one mounted
 * editor and one authenticated Owner session.
 */

import {
  useEffect,
  useState,
} from "react";

import GoldStorageSettingsPage from "./GoldStorageSettingsPage";

import {
  createGoldSettingsPersistence,
} from "../../storage/adapters/paisaruleGoldSettingsPersistence.R199";

type GoldPersistence =
  ReturnType<typeof createGoldSettingsPersistence>;

type Props = Readonly<{
  cloudBinding: string;
}>;

type EditorState = {
  binding: string;
  persistence: GoldPersistence;
};

export function PaisaruleCloudGoldSettings({
  cloudBinding,
}: Props) {

  const [editor,setEditor] =
    useState<EditorState | null>(null);

  const [failed,setFailed] = useState(false);

  useEffect(() => {

    let persistence: GoldPersistence | null = null;

    setEditor(null);
    setFailed(false);

    try {

      persistence =
        createGoldSettingsPersistence(cloudBinding);

      setEditor({
        binding:cloudBinding,
        persistence,
      });

    } catch {

      setFailed(true);
    }

    return () => {

      persistence?.dispose();
    };

  },[cloudBinding]);

  if (
    !editor ||
    editor.binding !== cloudBinding
  ) {

    return (
      <div
        role={failed ? "alert" : "status"}
        aria-live="polite"
        style={{
          padding:16,
          color:"inherit",
        }}
      >
        {failed
          ? "Gold Storage is unavailable. Reopen Settings after verifying your Cloud session."
          : "Loading Gold Storage..."}
      </div>
    );
  }

  return (
    <GoldStorageSettingsPage
      key={cloudBinding}
      persistence={editor.persistence}
    />
  );
}