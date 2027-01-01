import { useCallback, useEffect, useRef, useState } from "react";

import {
  ArrowLeft,
  RefreshCw,
  LogOut,
  Users,
  Search,
  ShieldCheck,
  Clock,
  ShieldOff,
  Save
} from "lucide-react";

import {
  istInputToUtc,
  utcToIstInput
} from "./paisaruleSubscriberTime.T2";

import "./PaisaruleSubscribers.T2.css";

type Mode = "ACTIVE" | "MAINTENANCE" | "BLOCKED";

type Subscriber = {
  registrationIntentId: string;
  username: string;
  businessName: string;
  branchName: string;
  mode: Mode;
  effectiveMode: Mode;
  startsAt: string | null;
  endsAt: string | null;
  revision: string;
};

type Update = {
  registrationIntentId: string;
  mode: Mode;
  startsAt: string | null;
  endsAt: string | null;
  revision: string;
};

type Props = {
  onBack: () => void;
  onLogout: () => void;
  onUnauthorized: () => void;
};

const PATH = "/registration/admin/subscribers";

const ORIGIN = "https://durgiri-admin.paisarule.com";

const labels: Record<Mode,string> = {
  ACTIVE:"Active",
  MAINTENANCE:"Maintenance",
  BLOCKED:"Blocked"
};

function isMode(value: unknown): value is Mode {

  return value === "ACTIVE" ||
    value === "MAINTENANCE" ||
    value === "BLOCKED";
}

function isInstant(value: unknown): value is string {

  return typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}

function isSubscriber(value: unknown): value is Subscriber {

  if (!value || typeof value !== "object") return false;

  const r = value as Record<string,unknown>;

  if (
    typeof r.registrationIntentId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      .test(r.registrationIntentId) ||
    typeof r.username !== "string" ||
    typeof r.businessName !== "string" ||
    typeof r.branchName !== "string" ||
    !isMode(r.mode) ||
    !isMode(r.effectiveMode) ||
    typeof r.revision !== "string" ||
    !/^(0|[1-9]\d{0,18})$/.test(r.revision)
  ) return false;

  if (r.mode === "ACTIVE") {

    return r.startsAt === null &&
      r.endsAt === null &&
      r.effectiveMode === "ACTIVE";
  }

  return isInstant(r.startsAt) &&
    isInstant(r.endsAt) &&
    Date.parse(r.endsAt) > Date.parse(r.startsAt) &&
    (
      r.effectiveMode === r.mode ||
      r.effectiveMode === "ACTIVE"
    );
}

function ModeBadge({mode}:{mode:Mode}) {

  return (
    <span className={"pr-sub-badge " + mode.toLowerCase()}>
      <span className="pr-sub-dot"/>
      {labels[mode]}
    </span>
  );
}

async function adminRequest(
  path:string,
  signal:AbortSignal,
  onUnauthorized:()=>void,
  options:RequestInit={}
):Promise<Record<string,unknown>> {

  if (window.location.origin !== ORIGIN) {
    throw Error("Private developer access required.");
  }

  const response = await fetch(path,{
    ...options,
    credentials:"same-origin",
    cache:"no-store",
    redirect:"error",
    signal,
    headers:{
      Accept:"application/json",
      ...options.headers
    }
  });

  if (
    response.status === 401 ||
    response.status === 403
  ) {

    if (!signal.aborted) onUnauthorized();

    throw Error("Developer session required.");
  }

  if (response.status === 409) {
    throw Error("Access settings changed. Refresh before saving.");
  }

  if (
    !response.ok ||
    !(response.headers.get("content-type") || "")
      .toLowerCase().includes("application/json")
  ) {
    throw Error("Server confirmation unavailable. Refresh to verify.");
  }

  const data:unknown = await response.json();

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("success" in data) ||
    data.success !== true
  ) {
    throw Error("Server response could not be verified.");
  }

  return data as Record<string,unknown>;
}

function SubscriberRow({
  row,
  index,
  disabled,
  onSave
}:{
  row:Subscriber;
  index:number;
  disabled:boolean;
  onSave:(update:Update)=>Promise<void>;
}) {

  const [mode,setMode] = useState<Mode>(row.mode);

  const [from,setFrom] = useState(
    utcToIstInput(row.startsAt)
  );

  const [to,setTo] = useState(
    utcToIstInput(row.endsAt)
  );

  const [error,setError] = useState("");

  const dirty =
    mode !== row.mode ||
    (
      mode !== "ACTIVE" &&
      (
        from !== utcToIstInput(row.startsAt) ||
        to !== utcToIstInput(row.endsAt)
      )
    );

  async function save() {

    if (disabled || !dirty) return;

    setError("");

    let startsAt:string|null = null;

    let endsAt:string|null = null;

    try {

      if (mode !== "ACTIVE") {

        startsAt = istInputToUtc(from);

        endsAt = istInputToUtc(to);

        if (Date.parse(endsAt) <= Date.parse(startsAt)) {
          throw Error("To time must be after From time.");
        }
      }

    } catch (e) {

      setError(
        e instanceof Error ? e.message : "Invalid dates."
      );

      return;
    }

    await onSave({
      registrationIntentId:row.registrationIntentId,
      mode,
      startsAt,
      endsAt,
      revision:row.revision
    });
  }

  return (
    <tr>
      <td className="pr-sub-number">{index + 1}</td>

      <td>
        <strong className="pr-sub-username">
          {row.username}
        </strong>
      </td>

      <td>{row.businessName}</td>

      <td>{row.branchName}</td>

      <td>
        <div className="pr-sub-mode">

          <ModeBadge mode={row.effectiveMode}/>

          <select
            aria-label={"Mode for " + row.username}
            className={"pr-sub-input pr-sub-select " + mode.toLowerCase()}
            value={mode}
            disabled={disabled}
            onChange={event => {

              const value = event.target.value;

              if (isMode(value)) {
                setMode(value);
                setError("");
              }

              if (value === "ACTIVE") {
                setFrom("");
                setTo("");
              }
            }}
          >
            <option value="ACTIVE">Active</option>
            <option value="MAINTENANCE">Maintenance</option>
            <option value="BLOCKED">Blocked</option>
          </select>

          {row.mode !== row.effectiveMode && (
            <small>
              {labels[row.mode]} window saved
            </small>
          )}
        </div>
      </td>

      <td>
        <input
          type="datetime-local"
          className="pr-sub-input"
          aria-label={"From date and time IST for " + row.username}
          disabled={disabled || mode === "ACTIVE"}
          value={mode === "ACTIVE" ? "" : from}
          onChange={event => setFrom(event.target.value)}
        />
      </td>

      <td>
        <input
          type="datetime-local"
          className="pr-sub-input"
          aria-label={"To date and time IST for " + row.username}
          disabled={disabled || mode === "ACTIVE"}
          value={mode === "ACTIVE" ? "" : to}
          onChange={event => setTo(event.target.value)}
        />
      </td>

      <td>
        <button
          type="button"
          className="pr-sub-save"
          disabled={disabled || !dirty}
          onClick={() => void save()}
        >
          <Save size={16} aria-hidden="true"/>
          Save
        </button>

        {error && (
          <small className="pr-sub-error-text" role="alert">
            {error}
          </small>
        )}
      </td>
    </tr>
  );
}

export default function PaisaruleSubscribers({
  onBack,
  onLogout,
  onUnauthorized
}:Props) {

  const [rows,setRows] = useState<Subscriber[]>([]);

  const [query,setQuery] = useState("");

  const [loading,setLoading] = useState(true);

  const [saving,setSaving] = useState(false);

  const [uncertain,setUncertain] = useState(false);

  const [notice,setNotice] = useState("");

  const [error,setError] = useState("");

  const [refreshVersion,setRefreshVersion] = useState(0);

  const request = useRef<AbortController|null>(null);

  const saveRequest = useRef<AbortController|null>(null);

  const saveLock = useRef(false);

  const refresh = useCallback(async () => {

    request.current?.abort();

    const controller = new AbortController();

    request.current = controller;

    const timer = window.setTimeout(
      () => controller.abort(),15000
    );

    setLoading(true);
    setError("");

    try {

      const data = await adminRequest(
        PATH,
        controller.signal,
        onUnauthorized
      );

      if (
        !Array.isArray(data.subscribers) ||
        !data.subscribers.every(isSubscriber)
      ) {
        throw Error("Invalid Subscribers response.");
      }

      const records = data.subscribers;

      if (
        new Set(records.map(r => r.registrationIntentId))
          .size !== records.length
      ) {
        throw Error("Duplicate Subscriber identity.");
      }

      if (request.current !== controller) return;

      setRows(records);
      setRefreshVersion(value => value + 1);
      setUncertain(false);

    } catch (e) {

      if (request.current !== controller) return;

      setUncertain(true);

      setError(
        e instanceof Error ? e.message :
          "Could not load Subscribers."
      );

    } finally {

      window.clearTimeout(timer);

      if (request.current === controller) {
        setLoading(false);
      }
    }

  },[onUnauthorized]);

  useEffect(() => {

    void refresh();

    return () => {

      const current = request.current;

      request.current = null;

      current?.abort();

      saveRequest.current?.abort();
    };

  },[refresh]);

  async function save(update:Update) {

    if (
      saveLock.current ||
      loading ||
      uncertain
    ) return;

    saveLock.current = true;

    setSaving(true);
    setNotice("");
    setError("");

    const controller = new AbortController();

    saveRequest.current = controller;

    const timer = window.setTimeout(
      () => controller.abort(),20000
    );

    try {

      const csrf = await adminRequest(
        "/admin/cloud/v1/csrf",
        controller.signal,
        onUnauthorized
      );

      if (
        typeof csrf.csrfToken !== "string" ||
        csrf.csrfToken.length < 10 ||
        csrf.csrfToken.length > 4096
      ) {
        throw Error("Secure write verification unavailable.");
      }

      const data = await adminRequest(
        PATH,
        controller.signal,
        onUnauthorized,
        {
          method:"POST",

          headers:{
            "Content-Type":"application/json",
            "x-pr-admin-csrf":csrf.csrfToken
          },

          body:JSON.stringify(update)
        }
      );

      const record = data.subscriber as
        Record<string,unknown> | undefined;

      if (
        !record ||
        record.registrationIntentId !== update.registrationIntentId ||
        record.mode !== update.mode ||
        record.startsAt !== update.startsAt ||
        record.endsAt !== update.endsAt ||
        typeof record.revision !== "string" ||
        !/^[1-9]\d{0,18}$/.test(record.revision) ||
        BigInt(record.revision) !== BigInt(update.revision)+1n
      ) {
        throw Error("Save confirmation unavailable. Refresh to verify.");
      }

      setNotice("Subscriber access settings saved.");

      await refresh();

    } catch (e) {

      setUncertain(true);

      setError(
        e instanceof Error ? e.message :
          "Save not confirmed. Refresh before retrying."
      );

    } finally {

      window.clearTimeout(timer);
      saveRequest.current = null;
      saveLock.current = false;
      setSaving(false);
    }
  }

  const filtered = rows.filter(row => {

    const key = query.trim().toLowerCase();

    return [
      row.username,
      row.businessName,
      row.branchName
    ].some(value => value.toLowerCase().includes(key));
  });

  return (
    <main
      className="pr-sub-page"
      data-paisarule-cloud-dashboard="verified"
      data-paisarule-admin-page="subscribers"
    >
      <header className="pr-sub-header">

        <div>
          <strong className="pr-sub-brand">PAISARULE CLOUD</strong>

          <h1>
            <Users size={32} aria-hidden="true"/>
            Subscribers
          </h1>

          <p>Individual owner access management</p>
        </div>

        <div className="pr-sub-actions">

          <button
            type="button"
            className="pr-admin-action"
            disabled={saving}
            onClick={onBack}
          >
            <ArrowLeft size={17}/>
            Control Center
          </button>

          <button
            type="button"
            className="pr-admin-action"
            disabled={loading || saving}
            onClick={() => {
              setNotice("");
              void refresh();
            }}
          >
            <RefreshCw size={17}/>
            Refresh
          </button>

          <button
            type="button"
            className="pr-admin-action pr-admin-signout"
            disabled={saving}
            onClick={onLogout}
          >
            <LogOut size={17}/>
            Sign Out
          </button>
        </div>
      </header>

      <section className="pr-sub-metrics">

        {([
          ["ACTIVE",ShieldCheck],
          ["MAINTENANCE",Clock],
          ["BLOCKED",ShieldOff]
        ] as const).map(([mode,Icon]) => (

          <div
            key={mode}
            className={"pr-sub-metric " + mode.toLowerCase()}
          >
            <Icon size={23}/>

            <span>{labels[mode]}</span>

            <strong>
              {loading || uncertain ? "-" :
                rows.filter(r => r.effectiveMode === mode).length}
            </strong>
          </div>
        ))}
      </section>

      <section className="pr-sub-panel">

        <div className="pr-sub-toolbar">

          <div>
            <h2>Registered Subscribers</h2>

            <p>
              All date and time values are in IST (UTC +05:30).
            </p>
          </div>

          <label className="pr-sub-search">
            <Search size={19}/>

            <input
              aria-label="Search Subscribers"
              placeholder="Search username, business or branch"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </label>
        </div>

        {notice && (
          <p className="pr-sub-notice" role="status">
            {notice}
          </p>
        )}

        {error && (
          <p className="pr-sub-alert" role="alert">
            {error}
          </p>
        )}

        {uncertain && (
          <p className="pr-sub-alert">
            Refresh to verify current restrictions before editing.
          </p>
        )}

        <div className="pr-sub-table-wrap">

          <table className="pr-sub-table">

            <thead>
              <tr>
                <th scope="col">Sl.No</th>
                <th scope="col">Username</th>
                <th scope="col">Business Name</th>
                <th scope="col">Branch Name</th>
                <th scope="col">Mode</th>
                <th scope="col">From Date &amp; Time</th>
                <th scope="col">To Date &amp; Time</th>
                <th scope="col">Action</th>
              </tr>
            </thead>

            <tbody>

              {filtered.map(row => (
                <SubscriberRow
                  key={
                    row.registrationIntentId +
                    ":" + row.revision +
                    ":" + refreshVersion
                  }
                  row={row}
                  index={rows.indexOf(row)}
                  disabled={loading || saving || uncertain}
                  onSave={save}
                />
              ))}

              {filtered.length === 0 && !uncertain && (
                <tr>
                  <td colSpan={8} className="pr-sub-empty">
                    {loading ? "Loading Subscribers..." :
                      "No matching Subscribers."}
                  </td>
                </tr>
              )}

            </tbody>
          </table>
        </div>

        <footer className="pr-sub-footer">
          {filtered.length} of {rows.length} Subscribers

          <span>
            Restrictions expire automatically at the selected To time.
          </span>
        </footer>

      </section>
    </main>
  );
}