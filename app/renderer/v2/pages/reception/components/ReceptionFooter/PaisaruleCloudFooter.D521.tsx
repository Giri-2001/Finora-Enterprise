import { Clock3, Database, Info } from "lucide-react";

import { version as packageVersion }
  from "../../../../../../../package.json";

import { useResponsive }
  from "../../../../utils/responsive";

import { useTheme }
  from "../../../../themes/hooks";

import { createReceptionFooterStyles }
  from "./styles";

type Props = {
  expiresAt: string;
};

export default function PaisaruleCloudFooter({
  expiresAt
}: Props) {

  const {tokens,isMobile}=useResponsive();

  const {theme}=useTheme();

  const {

    containerStyle,
    contentStyle,
    storageBadgeStyle,
    metadataLabelStyle,
    metadataValueStyle

  }=createReceptionFooterStyles(
    tokens,theme,isMobile
  );

  const expiry=Date.parse(expiresAt);

  const sessionDisplay=Number.isFinite(expiry)
    ? new Date(expiry).toLocaleTimeString(
        "en-IN",
        {
          timeZone:"Asia/Kolkata",
          hour:"2-digit",
          minute:"2-digit",
          hour12:true
        }
      )+" IST"
    : "Unavailable";

  return (

    <footer style={containerStyle}>

      <div style={{

        ...contentStyle,

        width:"100%",
        maxWidth:"100%",
        minWidth:0,
        boxSizing:"border-box",

        display:"grid",
        justifyItems:"stretch",
        alignItems:"stretch",

        gridTemplateColumns:isMobile
          ?"minmax(0, 1fr)"
          :"repeat(3, minmax(0, 1fr))"

      }}>

        <div style={{
          ...storageBadgeStyle,

          width:"100%",
          maxWidth:"100%",
          minWidth:0,

          boxSizing:"border-box",

          justifySelf:"stretch",
          alignSelf:"stretch",

          display:"flex",
          alignItems:"center",
          justifyContent:"center",
          flexWrap:"wrap"
        }}>

          <Database size={14} aria-hidden="true" />

          <span style={metadataLabelStyle}>
            Storage Mode
          </span>

          <span style={metadataValueStyle}>
            Cloud (Authenticated)
          </span>

        </div>

        <div style={{
          ...storageBadgeStyle,

          width:"100%",
          maxWidth:"100%",
          minWidth:0,

          boxSizing:"border-box",

          justifySelf:"stretch",
          alignSelf:"stretch",

          display:"flex",
          alignItems:"center",
          justifyContent:"center",
          flexWrap:"wrap"
        }}>

          <Clock3 size={14} aria-hidden="true" />

          <span style={metadataLabelStyle}>
            Session Expires
          </span>

          <span style={metadataValueStyle}>
            {sessionDisplay}
          </span>

        </div>

        <div style={{
          ...storageBadgeStyle,

          width:"100%",
          maxWidth:"100%",
          minWidth:0,

          boxSizing:"border-box",

          justifySelf:"stretch",
          alignSelf:"stretch",

          display:"flex",
          alignItems:"center",
          justifyContent:"center",
          flexWrap:"wrap"
        }}>

          <Info size={14} aria-hidden="true" />

          <span style={metadataLabelStyle}>
            Version
          </span>

          <span style={metadataValueStyle}>
            {packageVersion}
          </span>

        </div>

      </div>

    </footer>
  );
}