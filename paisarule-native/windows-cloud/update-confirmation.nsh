!ifndef PAISARULE_VERSION_POLICY_INCLUDED
!define PAISARULE_VERSION_POLICY_INCLUDED

!include "WordFunc.nsh"

!macro PaisaruleCompareVersions INSTALLED TARGET RESULT
    ${VersionCompare} "${INSTALLED}" "${TARGET}" ${RESULT}
!macroend

!macro customInit

    Push $0
    Push $1

    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\1143659f-4415-5aaf-8532-b922690ce3ce" "DisplayVersion"

    StrCmp $0 "" paisarule_policy_allow

    !insertmacro PaisaruleCompareVersions "$0" "${VERSION}" $1

    StrCmp $1 "2" paisarule_policy_upgrade
    StrCmp $1 "0" paisarule_policy_block
    StrCmp $1 "1" paisarule_policy_block

    Goto paisarule_policy_cancel

    paisarule_policy_upgrade:

        IfSilent paisarule_policy_cancel

        MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "PAISARULE $0 is already installed.$\r$\n$\r$\nDo you want to update PAISARULE to version ${VERSION}?" IDYES paisarule_policy_allow

        Goto paisarule_policy_cancel

    paisarule_policy_block:

        IfSilent paisarule_policy_cancel

        Push $2
        Push $3

        StrCpy $2 "PAISARULE $0 is already installed."

        ; TASKDIALOGCONFIG for the x86 Unicode NSIS process.
        ; One custom button, with ID 100 and label Done.

        System::Call '*(i 100, w "Done") p.r3'

        System::Call '*(i 96, p 0, p 0, i 8, i 0, w "PAISARULE Setup", p -3, w r2, p 0, i 1, p r3, i 100, i 0, p 0, i 0, p 0, p 0, p 0, p 0, p 0, p 0, p 0, p 0, i 0) p.r2'

        System::Call 'comctl32::TaskDialogIndirect(p r2, *i .r1, p 0, p 0) i.r1'

        System::Free $2
        System::Free $3

        Pop $3
        Pop $2

        StrCmp $1 "0" paisarule_policy_cancel

        MessageBox MB_OK|MB_ICONINFORMATION "PAISARULE $0 is already installed."

    paisarule_policy_cancel:

        Pop $1
        Pop $0

        SetErrorLevel 1
        Quit

    paisarule_policy_allow:

        Pop $1
        Pop $0

!macroend

!endif