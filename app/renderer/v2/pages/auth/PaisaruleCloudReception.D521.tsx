
import {
  GOLD_STUDIO_RESUME_QUERY,
  matchesGoldResumeScope,
  type GoldStudioResumeHint,
} from "../../components/customers/office/CustomerOffice/components/GoldCloudLoanStudioContract.T4R19G2F";

import {
  evaluateOwnerRenewalWindow,
  OWNER_RENEWAL_INTERVAL_MS,
} from "../../services/auth/paisaruleOwnerRenewalWindow.T3";
import GlobalLoadingOverlay from "../../components/common/feedback/GlobalLoadingOverlay";
import { lazy, Suspense } from "react";
const loadSettingsPage = () => import("../settings/SettingsPage");

const SettingsPage = lazy(loadSettingsPage);
const loadReportsPage = () => import("../reports/ReportsPage");
const ReportsPage = lazy(loadReportsPage);
const loadAccountsOffice = () => import("../accounts/AccountsOffice");
const AccountsOffice = lazy(loadAccountsOffice);
const loadCollectionsOffice = () => import("../collections/CollectionsOffice");
const CollectionsOffice = lazy(loadCollectionsOffice);
const loadCollectionStudioPage = () => import("../../components/collections/collectionStudio/CollectionStudioPage");
const CollectionStudioPage = lazy(loadCollectionStudioPage);

import {
  setPaisaruleAuthenticatedCloudContext,
  getPaisaruleVerifiedNumberingScope,
  clearPaisaruleAuthenticatedCloudContext
} from "../../services/business/businessContextService";

import AppShell from "../../layouts/AppShell";

import {
  parseOtpIssue,
  parseOtpVerify
} from "../../components/notifications/customer-notifications.T7/customerConsentOtp.T1";

import {
  CustomerNotificationApiContext,
  type CustomerNotificationApi,
  type CustomerNotificationPreference
} from "../../components/notifications/customer-notifications.T7/CustomerNotificationData.T7";
import type { NotificationInboxApi, NotificationPage } from "../../components/notifications/customer-notifications.T7/NotificationCenter.T7";

const loadCustomerDepartment = () => import("../../components/customers/hub/CustomerDepartment");
const CustomerDepartment = lazy(loadCustomerDepartment);

const loadLoansPage = () => import("../loans/LoansPage");
const LoansPage = lazy(loadLoansPage);

import PaisaruleCloudFooter
  from "../reception/components/ReceptionFooter/PaisaruleCloudFooter.D521";

import {
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";

import ReceptionPage
  from "../reception";

import type {
  OwnerCloudSession
} from "./paisaruleOwnerAuthClient.D521";

import {
  watchBrowserOwnerRevocation
} from "./paisaruleBrowserRevocation.T2";

type Props = {
  session: OwnerCloudSession;
  onLogout: () => void;
};

type Phase =
  | "CHECKING"
  | "READY"
  | "NETWORK_LOCK"
  | "SESSION_LOCK";

type Result =
  | "OK"
  | "INVALID"
  | "UNAVAILABLE";

const BASE = "/owner/auth/session";

export default function PaisaruleCloudReception({

  session,
  onLogout

}: Props) {

  const [phase,setPhase] =
    useState<Phase>("CHECKING");

  const [page,setPage] =
    useState<
      "reception" |
      "customerDepartment" |
      "loans" |
      "collections" |
      "accounts" | "reports" | "settings"
    >("reception");

  const [collectionStudioOpen, setCollectionStudioOpen] =
    useState(false);

  // PAISARULE_R88H13T16C
  // Navigation metadata only. No financial data or credentials.
  const navigationKey =
    "PAISARULE_ACTIVE_PAGE_V1";

  const navigationScope = session.loginAt
    ? JSON.stringify([
        session.ownerId,
        session.branchId,
        session.loginAt
      ])
    : "";

  function websiteNavigationStorage(): Storage {

    // PAISARULE TASK3 R37N8D6M6S5D5
    // Website page metadata only.
    // Authentication remains server-authoritative.

    const isWebsite =
      window.location.origin === "https://paisarule.com" &&
      !("paisaruleNativeAuth" in window);

    return isWebsite
      ? window.localStorage
      : window.sessionStorage;
  }

  function clearReloadNavigation(): void {
    try {
      websiteNavigationStorage().removeItem(navigationKey);
    } catch {
      // Storage availability must not block navigation.
    }
  }

  // PAISARULE_TASK3_NATIVE_NAVIGATION_IPC

  type NativeNavigation = {
    getResumeNavigation: () => Promise<{
      success?: boolean;
      navigation?: {
        page?: unknown;
        collectionStudioOpen?: unknown;
      };
    }>;
    saveResumeNavigation: (value: {
      page: string;
      collectionStudioOpen: boolean;
    }) => Promise<unknown>;
  };

  const nativeNavigationReady = useRef(false);

  function getNativeNavigation(): NativeNavigation | null {

    const bridge = (
      window as unknown as {
        paisaruleNativeAuth?: NativeNavigation;
      }
    ).paisaruleNativeAuth;

    if (
      typeof bridge?.getResumeNavigation === "function" &&
      typeof bridge?.saveResumeNavigation === "function"
    ) {
      return bridge;
    }

    return null;
  }

  async function restoreReloadNavigation(): Promise<void> {

    if (!navigationScope) return;

    try {

      const native = getNativeNavigation();

      let saved: {
        scope?: string;
        page?: unknown;
        collectionStudioOpen?: unknown;
      };

      if (native) {

        const result = await native.getResumeNavigation();

        if (
          logoutRef.current ||
          logoutPendingRef.current
        ) {
          return;
        }

        if (
          result?.success !== true ||
          !result.navigation
        ) {
          return;
        }

        saved = {
          ...result.navigation,
          scope: navigationScope
        };

        nativeNavigationReady.current = true;

      } else {

        const raw =
          websiteNavigationStorage().getItem(navigationKey);

        if (!raw) return;

        saved = JSON.parse(raw);
      }

      if (saved?.scope !== navigationScope) {
        clearReloadNavigation();
        return;
      }

      switch (saved.page) {
        case "reception":
        case "customerDepartment":
        case "loans":
        case "collections":
        case "accounts":
        case "reports":
        case "settings":

          setPage(saved.page);

          setCollectionStudioOpen(
            saved.page === "collections" &&
            saved.collectionStudioOpen === true
          );

          break;

        default:
          clearReloadNavigation();
      }

    } catch {
      clearReloadNavigation();
    }
  }

  useEffect(() => {

    if (
      phase !== "READY" ||
      !navigationScope ||
      logoutRef.current ||
      logoutPendingRef.current
    ) {
      return;
    }

    const value = {
      page,
      collectionStudioOpen:
        page === "collections" &&
        collectionStudioOpen
    };

    const native = getNativeNavigation();

    if (native) {

      if (nativeNavigationReady.current) {

        void native.saveResumeNavigation(value)
          .catch(() => {});
      }

      return;
    }

    try {

      websiteNavigationStorage().setItem(
        navigationKey,
        JSON.stringify({
          scope: navigationScope,
          ...value
        })
      );

    } catch {
      // Navigation works normally without browser storage.
    }

  }, [phase, page, collectionStudioOpen, navigationScope]);

  const [collectionsRefreshKey, setCollectionsRefreshKey] =
    useState(0);

  const [cloudCollectionBusinessDate, setCloudCollectionBusinessDate] =
    useState<string | undefined>(undefined);

  const customerWizardOpenRef = useRef(false);

  const [loansRefreshKey, setLoansRefreshKey] =
    useState(0);

  const [cloudLoanBusinessDate, setCloudLoanBusinessDate] =
    useState<string | undefined>(undefined);

  useEffect(() => {

    if (page !== "loans" || phase !== "READY") {
      setCloudLoanBusinessDate(undefined);
      return;
    }

    function handleLoanBusinessDateChanged(event: Event): void {

      const detail = (
        event as CustomEvent<{
          businessDate?: string;
          serverBusinessDate?: string;
        }>
      ).detail;

      const selectedDate = detail?.businessDate;

      const serverDate = detail?.serverBusinessDate;

      if (!selectedDate) {

        setCloudLoanBusinessDate(undefined);

        return;
      }

      if (
        typeof serverDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(serverDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ||
        selectedDate < "2026-01-01" ||
        selectedDate > serverDate
      ) {
        return;
      }

      const parsed =
        new Date(selectedDate + "T00:00:00.000Z");

      const parsedServer =
        new Date(serverDate + "T00:00:00.000Z");

      if (
        !Number.isFinite(parsed.getTime()) ||
        !Number.isFinite(parsedServer.getTime()) ||
        parsed.toISOString().slice(0, 10) !== selectedDate ||
        parsedServer.toISOString().slice(0, 10) !== serverDate
      ) {
        return;
      }

      setCloudLoanBusinessDate(selectedDate);
    }

    window.addEventListener(
      "PAISARULE_LOAN_BUSINESS_DATE_CHANGED",
      handleLoanBusinessDateChanged
    );

    return () => {
      window.removeEventListener(
        "PAISARULE_LOAN_BUSINESS_DATE_CHANGED",
        handleLoanBusinessDateChanged
      );
    };

  }, [page, phase]);

  const customerWorkDeskOpenRef = useRef(false);

  useEffect(() => {

    const opened = () => {
      customerWorkDeskOpenRef.current = true;
    };

    const closed = () => {
      customerWorkDeskOpenRef.current = false;
    };

    window.addEventListener(
      "PAISARULE_CUSTOMER_WORKDESK_OPEN",
      opened
    );

    window.addEventListener(
      "PAISARULE_CUSTOMER_WORKDESK_CLOSE",
      closed
    );

    return () => {

      window.removeEventListener(
        "PAISARULE_CUSTOMER_WORKDESK_OPEN",
        opened
      );

      window.removeEventListener(
        "PAISARULE_CUSTOMER_WORKDESK_CLOSE",
        closed
      );

      customerWorkDeskOpenRef.current = false;

    };

  }, []);

  useEffect(() => {

    const opened = () => {
      customerWizardOpenRef.current = true;
    };

    const closed = () => {
      customerWizardOpenRef.current = false;
    };

    window.addEventListener(
      "FINORA_CUSTOMER_WIZARD_OPEN",
      opened
    );

    window.addEventListener(
      "FINORA_CUSTOMER_WIZARD_CLOSE",
      closed
    );

    return () => {

      window.removeEventListener(
        "FINORA_CUSTOMER_WIZARD_OPEN",
        opened
      );

      window.removeEventListener(
        "FINORA_CUSTOMER_WIZARD_CLOSE",
        closed
      );

      customerWizardOpenRef.current = false;

    };

  }, []);

  useEffect(() => {

    if (page !== "collections" || phase !== "READY") {
      setCollectionStudioOpen(false);
      return;
    }

    function handleCollectionStudioOpen(): void {

      if (
        !cloudBusinessRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return;
      }

      window.sessionStorage.removeItem(
        "finora:receipt-page:collections"
      );

      setCollectionStudioOpen(true);
    }

    window.addEventListener(
      "FINORA_V2_OPEN_COLLECTION_STUDIO",
      handleCollectionStudioOpen
    );

    return () => {
      window.removeEventListener(
        "FINORA_V2_OPEN_COLLECTION_STUDIO",
        handleCollectionStudioOpen
      );
    };

  }, [page, phase]);

  useEffect(() => {

    if (
      page !== "collections" ||
      !collectionStudioOpen ||
      phase !== "READY"
    ) {

      setCloudCollectionBusinessDate(undefined);
      return;
    }

    function handleCollectionDateChanged(event: Event): void {

      const date = (
        event as CustomEvent<{businessDate?: string}>
      ).detail?.businessDate;

      if (
        typeof date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date)
      ) {
        return;
      }

      const parsed = new Date(date + "T00:00:00.000Z");

      if (
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date
      ) {
        return;
      }

      const now = new Date();

      const today =
        String(now.getFullYear()).padStart(4, "0") +
        "-" + String(now.getMonth() + 1).padStart(2, "0") +
        "-" + String(now.getDate()).padStart(2, "0");

      if (date > today) {
        return;
      }

      setCloudCollectionBusinessDate(date);
    }

    window.addEventListener(
      "PAISARULE_COLLECTION_BUSINESS_DATE_CHANGED",
      handleCollectionDateChanged
    );

    return () => {
      window.removeEventListener(
        "PAISARULE_COLLECTION_BUSINESS_DATE_CHANGED",
        handleCollectionDateChanged
      );
    };

  }, [page, collectionStudioOpen, phase]);

  const [pageRefreshKey, setPageRefreshKey] = useState<number>(0);

  function handleRefreshCurrentPage(): void {
    if (page === "customerDepartment") {
      window.dispatchEvent(
        new CustomEvent(
          "FINORA_V2_CUSTOMER_DEPARTMENT_REFRESH",
        ),
      );

      return;
    }

    // PAISARULE_C129_R19_COLLECTION_BRAND_EVENT
    // Keep the active Collections workspace mounted.
    // The workspace listener will refresh data without navigation.
    if (page === "collections" && collectionStudioOpen) {
      window.dispatchEvent(
        new CustomEvent("PAISARULE_COLLECTION_BRAND_REFRESH"),
      );
      return;
    }

    setPageRefreshKey(
      (currentKey) => currentKey + 1,
    );
  }

  function navigateCloudPage(target:string){

    if (target === "settings") {

      if (
        phase !== "READY" ||
        !cloudBusinessRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return;
      }

      setMessage("");
      setPage("settings");
      return;
    }

    if (target === "reports") {

      if (
        phase !== "READY" ||
        !cloudBusinessRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return;
      }

      setMessage("");
      setPage("reports");
      return;
    }

    if (target === "accounts") {

      if (
        phase !== "READY" ||
        !cloudBusinessRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return;
      }

      setMessage("");
      setPage("accounts");
      return;
    }

    if (target === "collections") {

      if (
        phase !== "READY" ||
        !cloudBusinessRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return;
      }

      if (page !== "collections") {

        window.sessionStorage.removeItem(
          "finora:receipt-page:collections"
        );

        setCollectionStudioOpen(false);

        setCollectionsRefreshKey(
          (previous) => previous + 1
        );
      }

      setMessage("");
      setPage("collections");
      return;
    }

    if (target === "loans") {

      if (
        phase !== "READY" ||
        !cloudBusinessRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return;
      }

      if (page !== "loans") {
        window.sessionStorage.removeItem(
          "finora:receipt-page:loans"
        );

        window.sessionStorage.setItem(
          "FINORA_LOANS_ACTIVE_WORKSPACE",
          "LOANS_OFFICE"
        );

        setLoansRefreshKey(
          previous => previous + 1
        );
      }

      setMessage("");
      setPage("loans");

      return;
    }

    if(target==="customers" || target==="customerDepartment"){

      if(phase!=="READY" || !cloudBusinessRef.current ||
        logoutRef.current || logoutPendingRef.current){

        return;
      }

      setMessage("");
      setPage("customerDepartment");

      return;
    }

    if(target==="reception"){

      setCollectionStudioOpen(false);

      window.sessionStorage.removeItem(
        "finora:receipt-page:collections"
      );

      window.sessionStorage.removeItem(
        "finora:receipt-page:loans"
      );

      window.sessionStorage.removeItem(
        "FINORA_LOANS_ACTIVE_WORKSPACE"
      );

      customerWorkDeskOpenRef.current = false;

      customerWizardOpenRef.current = false;

      setMessage("");
      setPage("reception");

      return;
    }

    setMessage(
      "This department will be available after Cloud Storage integration."
    );
  }

  const [message,setMessage] =
    useState("");

  const [loggingOut,setLoggingOut] =
    useState(false);

  const [expiresAt,setExpiryState] =
    useState(session.expiresAt);

  const verifiedExpiryRef = useRef({
    binding: session.binding,
    expiryMs: Date.parse(session.expiresAt),
    deadline:
      performance.now() +
      Math.max(0, Date.parse(session.expiresAt) - Date.now())
  });

  function setExpiresAt(
    value: string,
    databaseNow?: string
  ): void {

    const expiryMs = Date.parse(value);

    const serverNow =
      databaseNow === undefined
        ? Date.now()
        : Date.parse(databaseNow);

    if (
      !Number.isFinite(expiryMs) ||
      !Number.isFinite(serverNow)
    ) return;

    const deadline =
      performance.now() +
      Math.max(0, expiryMs - serverNow);

    const previous = verifiedExpiryRef.current;

    verifiedExpiryRef.current = {
      binding: session.binding,
      expiryMs,
      deadline:
        previous.binding === session.binding &&
        previous.expiryMs === expiryMs
          ? Math.min(previous.deadline, deadline)
          : deadline
    };

    setExpiryState(value);
  }

  const [retry,setRetry] =
    useState(0);

  const cloudBusinessRef=useRef<string|null>(null);


function invalidateCloudContext(preservePage = false){

    if (preservePage && !goldResumeHintRef.current) {
      const found: GoldStudioResumeHint[] = [];

      window.dispatchEvent(new CustomEvent(
        GOLD_STUDIO_RESUME_QUERY,
        {
          detail: {
            accept(hint: GoldStudioResumeHint) {
              if (matchesGoldResumeScope(hint, session)) {
                found.push(hint);
              }
            },
          },
        }
      ));

      if (found.length === 1) {
        goldResumeHintRef.current = found[0];
      }
    }

    if (!preservePage) {
      goldResumeHintRef.current = null;
    }


    setCloudCollectionBusinessDate(undefined);

    setCollectionStudioOpen(false);

    window.sessionStorage.removeItem(
      "finora:receipt-page:collections"
    );

    setCloudLoanBusinessDate(undefined);

    window.sessionStorage.removeItem(
      "finora:receipt-page:loans"
    );

    window.sessionStorage.removeItem(
      "FINORA_LOANS_ACTIVE_WORKSPACE"
    );

    customerWorkDeskOpenRef.current = false;

    customerWizardOpenRef.current = false;

    cloudBusinessRef.current=null;

    if (!preservePage) {
      networkResumeBindingRef.current=null;
      setPage("reception");
    }

    clearPaisaruleAuthenticatedCloudContext();
  }

  const goldResumeHintRef =
    useRef<GoldStudioResumeHint | null>(null);

  const networkResumeBindingRef =
      useRef<string | null>(null);

    const logoutConfirmedRef=useRef(false);
    const logoutRef=useRef(false);

  const logoutPendingRef=useRef(false);

  const mountedRef=useRef(false);

  const requestRef=useRef<
    AbortController | null
  >(null);

  // PAISARULE_R88H14R20
  // Initial activation uses the recovered identity as
  // expected scope, never as a substitute for server auth.
  // Cloud binding still performs a fresh server verification.
  async function activateInitialCloud(
    signal: AbortSignal
  ): Promise<Result> {

    if (
      window.location.origin !== "https://paisarule.com" ||
      signal.aborted ||
      !mountedRef.current ||
      logoutRef.current ||
      logoutPendingRef.current
    ) {
      return "UNAVAILABLE";
    }

    const businessId = session.businessId;

    if (
      typeof businessId !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(businessId)
    ) {
      return "INVALID";
    }

    const abortActivation = () => {
      invalidateCloudContext();
    };

    signal.addEventListener(
      "abort",
      abortActivation,
      { once: true }
    );

    try {

      const activated =
        await setPaisaruleAuthenticatedCloudContext({
          ownerId: session.ownerId,
          businessId,
          branchId: session.branchId,
          binding: session.binding
        });

      if (
        signal.aborted ||
        !mountedRef.current ||
        logoutRef.current ||
        logoutPendingRef.current
      ) {
        return "UNAVAILABLE";
      }

      if (!activated.success) {
        invalidateCloudContext();
        return "UNAVAILABLE";
      }

      cloudBusinessRef.current = businessId;

      return "OK";

    } catch {

      if (
        mountedRef.current &&
        !signal.aborted &&
        !logoutRef.current &&
        !logoutPendingRef.current
      ) {
        invalidateCloudContext();
      }

      return "UNAVAILABLE";

    } finally {

      signal.removeEventListener(
        "abort",
        abortActivation
      );
    }
  }

  async function request(
    operation: "validate" | "touch" | "logout",
    signal: AbortSignal
  ): Promise<Result> {

    if(
      window.location.origin !==
        "https://paisarule.com"
    )return "INVALID";

    const path=operation==="validate"
      ?BASE
      :BASE+"/"+operation;

    try {

      const response=await fetch(path,{

        method:operation==="validate"
          ?"GET"
          :"POST",

        headers:{

          Accept:"application/json",

          "X-Paisarule-Session-Binding":session.binding
        },

        credentials:"same-origin",

        cache:"no-store",

        redirect:"error",

        referrerPolicy:"no-referrer",

        signal
      });

      if(response.status===401 || response.status===409){

        return "INVALID";
      }

      if(response.status!==200){

        return "UNAVAILABLE";
      }

      const data=await response.json();

      if(data?.success!==true){

        return "UNAVAILABLE";
      }

      if(operation==="logout"){

        return data.status==="OWNER_LOGGED_OUT"
          ?"OK"
          :"UNAVAILABLE";
      }

      const expected=operation==="validate"
        ?"OWNER_SESSION_VALID"
        :"OWNER_SESSION_RENEWED";

      if(

        data.status!==expected ||

        data.role!=="OWNER" || data.binding!==session.binding ||

        data.ownerId!==session.ownerId ||

        data.branchId!==session.branchId ||

        typeof data.databaseNow!=="string" ||

        typeof data.expiresAt!=="string" ||

        !Number.isFinite(
          Date.parse(data.databaseNow)
        ) ||

        !Number.isFinite(
          Date.parse(data.expiresAt)
        ) ||

        Date.parse(data.expiresAt)<=
          Date.parse(data.databaseNow)

      ){

        return "INVALID";
      }

      if(signal.aborted || !mountedRef.current ||
        logoutRef.current || logoutPendingRef.current){

        return "UNAVAILABLE";
      }

      if(operation==="validate"){

        const businessId=data.businessId;

        if(
          typeof businessId!=="string" || businessId!==session.businessId ||
          !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(businessId)
        ){

          return "INVALID";
        }

        if(
          cloudBusinessRef.current!==null &&
          cloudBusinessRef.current!==businessId
        ){

          invalidateCloudContext();

          return "INVALID";
        }

        if(cloudBusinessRef.current===null){

          const abortActivation=()=>{
            invalidateCloudContext(
              networkResumeBindingRef.current === session.binding
            );
          };

          signal.addEventListener(
            "abort",
            abortActivation,
            {once:true}
          );

          try{

            const activated=
              await setPaisaruleAuthenticatedCloudContext({

                ownerId:session.ownerId,

                businessId,

                branchId:session.branchId,

                binding:session.binding

              });

            if(
              signal.aborted ||
              !mountedRef.current ||
              logoutRef.current ||
              logoutPendingRef.current
            ){

              return "UNAVAILABLE";
            }

            if(!activated.success){
              invalidateCloudContext(
                networkResumeBindingRef.current === session.binding
              );
              return "UNAVAILABLE";
            }

            cloudBusinessRef.current=businessId;

          }finally{

            signal.removeEventListener(
              "abort",
              abortActivation
            );
          }
        }
      }

      if(mountedRef.current && !signal.aborted){

        setExpiresAt(data.expiresAt, data.databaseNow);
      }

      return "OK";

    }catch{

      return "UNAVAILABLE";
    }
  }

  useEffect(()=>{

    mountedRef.current=true;

    let active=true;

    let busy=false;

    let authorized=false;
    let restorePageOnReady =
      networkResumeBindingRef.current !== session.binding;
    let initialFastPath =
      networkResumeBindingRef.current !== session.binding;

    let terminal=false;

    // R189B: Keep verification pending until the initial
    // authoritative result or bounded transient retry completes.
    // PAISARULE_R88H14R2A: bounded validation retry

    let networkLocked=false;

    let attemptedWindow=0; let attemptedExpiry=NaN;
    let lastVerifiedAt=-Infinity;

    let timeout:
      ReturnType<typeof setTimeout> | null=null;

    async function check(

      operation:"validate"|"touch"

    ){

      if(

        !active ||
        busy ||
        terminal ||
        logoutRef.current ||
        logoutPendingRef.current
      )return;

      if(operation==="touch"&&!authorized){

        return;
      }

      busy=true;

      if(networkLocked && operation==="validate"){
        setPhase("CHECKING");
      }

      const controller=new AbortController();

      requestRef.current=controller;

      timeout=setTimeout(()=>{

        controller.abort();

      },15000);

      try{

        const useInitialFastPath =
          initialFastPath &&
          operation==="validate" &&
          cloudBusinessRef.current===null;

        initialFastPath=false;

        let result = useInitialFastPath
          ? await activateInitialCloud(controller.signal)
          : await request(operation, controller.signal);

        // Retry an unavailable validation once.
        // Never retry INVALID or bypass identity verification.
        // The existing request deadline remains authoritative.
        if(
          operation==="validate" &&
          result==="UNAVAILABLE" &&
          active &&
          !controller.signal.aborted &&
          !logoutRef.current &&
          !logoutPendingRef.current
        ){
          await new Promise<void>(resolve=>{
            window.setTimeout(resolve,400);
          });

          if(
            active &&
            !controller.signal.aborted &&
            !logoutRef.current &&
            !logoutPendingRef.current
          ){
            result=await request(
              "validate",
              controller.signal
            );
          }
        }

        if(!active || terminal || logoutRef.current || logoutPendingRef.current)return;



        // A timed-out response must never unlock Reception.
        if(controller.signal.aborted && result==="OK"){
          result="UNAVAILABLE";
        }

        if(result==="OK"){
          lastVerifiedAt=performance.now();

          authorized=true;

          networkLocked=false;

          if (restorePageOnReady) {
            restorePageOnReady=false;
            await restoreReloadNavigation();

            if (
              logoutRef.current ||
              logoutPendingRef.current
            ) {
              return;
            }
          }

          networkResumeBindingRef.current=null;
          setPhase("READY");

        }else if(result==="INVALID"){

          authorized=false;

          terminal=true;

          networkLocked=false;

          clearReloadNavigation();

          invalidateCloudContext();

          setPhase("SESSION_LOCK");

          onLogout();

        }else{

          authorized=false;
          networkLocked=true;

          // PAISARULE T4R19-G3L-B1-R1
          const preservePage =
            Number.isFinite(lastVerifiedAt) ||
            networkResumeBindingRef.current === session.binding;

          if (preservePage) {
            networkResumeBindingRef.current=session.binding;
          }

          restorePageOnReady=!preservePage;

          // Always clear the active Cloud authority.
          invalidateCloudContext(preservePage);

          setPhase("NETWORK_LOCK");
        }

      }finally{

        if(timeout!==null){

          clearTimeout(timeout);

          timeout=null;
        }

        if(requestRef.current===controller){

          requestRef.current=null;
        }

        busy=false;
      }
    }

    const expireIfDue = (): boolean => {

      if (
        !active ||
        terminal ||
        logoutRef.current ||
        logoutPendingRef.current
      ) return true;

      const evidence = verifiedExpiryRef.current;

      if (
        evidence.binding === session.binding &&
        Number.isFinite(evidence.deadline) &&
        performance.now() < evidence.deadline
      ) return false;

      terminal=true;
      authorized=false;
      networkLocked=false;

      requestRef.current?.abort();

      clearReloadNavigation();
      invalidateCloudContext();

      setPhase("SESSION_LOCK");

      onLogout();

      return true;
    };

    const activity=(event:Event)=>{

      if (
        !event.isTrusted ||
        expireIfDue() ||
        !authorized ||
        terminal ||
        busy ||
        logoutRef.current ||
        logoutPendingRef.current ||
        document.visibilityState!=="visible"
      ) return;

      const evidence = verifiedExpiryRef.current;

      if (attemptedExpiry !== evidence.expiryMs) {

        attemptedExpiry=evidence.expiryMs;
        attemptedWindow=0;
      }

      const decision = evaluateOwnerRenewalWindow(
        performance.now(),
        evidence.deadline,
        attemptedWindow,
        true
      );

      if (decision.action !== "RENEW") return;

      attemptedWindow=decision.window;

      void check("touch");
    };


    const validate=()=>{ if(!expireIfDue() && document.visibilityState==="visible"){

        void check("validate");
      }
    };

    const resume=()=>{ if(expireIfDue()) return;

      // PAISARULE_R88H14R2A
      // Coalesce closely spaced focus events.

      if(
        authorized &&
        !networkLocked &&
        performance.now()-lastVerifiedAt<1000
      ){
        return;
      }

      if(

        active &&
        !busy &&
        !terminal &&
        !logoutRef.current &&
        !logoutPendingRef.current &&
        document.visibilityState==="visible"

      ){

        authorized=false;

        // Revalidate silently on focus or visibility change.
        // Keep the current page mounted while checking.
        void check("validate");
      }
    };

    const events=[
      "pointerdown",
      "keydown",
      "input",
      "wheel",
      "touchstart"
    ];

    for(const event of events){

      window.addEventListener(
        event,
        activity,
        {passive:true}
      );
    }

    document.addEventListener(
      "visibilitychange",resume
    );

    window.addEventListener("focus",resume);
    window.addEventListener("online",resume);

    // PAISARULE T4R19-G3L-C1
    // Retry only an explicitly requested pending sign out.
    function retryPendingLogout(): void {
      if (
        active &&
        !terminal &&
        mountedRef.current &&
        logoutPendingRef.current &&
        !logoutRef.current &&
        !logoutConfirmedRef.current
      ) {
        void logout();
      }
    }

    window.addEventListener(
      "online",
      retryPendingLogout
    );


    const interval=window.setInterval(
      validate,
      OWNER_RENEWAL_INTERVAL_MS
    );

    const expiryTimer=window.setInterval(
      expireIfDue,
      1000
    );

    // Initial verification never renews expiry.

    void check("validate");

    // PAISARULE TASK2 HF2: Website-only remote revocation.
    const stopRevocationWatch =
      window.location.origin === "https://paisarule.com" &&
      !("paisaruleNativeAuth" in window)
        ? watchBrowserOwnerRevocation(session, () => {
            if (
              !active ||
              terminal ||
              logoutRef.current ||
              logoutPendingRef.current
            ) return;

            terminal = true;
            authorized = false;
            networkLocked = false;

            requestRef.current?.abort();

            try {
              clearReloadNavigation();
              invalidateCloudContext();
            } finally {
              setPhase("SESSION_LOCK");
              onLogout();
            }
          })
        : () => {};

    return ()=>{

      active=false;
      stopRevocationWatch();

      mountedRef.current=false;
      requestRef.current?.abort();

      invalidateCloudContext(
        networkLocked &&
        !terminal &&
        !logoutRef.current &&
        !logoutPendingRef.current &&
        networkResumeBindingRef.current === session.binding
      );

      if(timeout!==null){

        clearTimeout(timeout);
      }

      clearInterval(interval); clearInterval(expiryTimer);

      for(const event of events){

        window.removeEventListener(
          event,activity
        );
      }

      document.removeEventListener(
        "visibilitychange",resume
      );

      window.removeEventListener(
        "focus",resume
      );
      window.removeEventListener(
        "online",resume
      );

      window.removeEventListener(
        "online",
        retryPendingLogout
      );

    };

  },[session.binding,retry]);

  async function logout(){

    if(
      logoutRef.current ||
      logoutConfirmedRef.current
    )return;

    logoutRef.current=true;

    logoutPendingRef.current=true;

    clearReloadNavigation();

    invalidateCloudContext();

    setLoggingOut(true);

    setPhase("CHECKING");

    setMessage("");

    requestRef.current?.abort();

    const controller=new AbortController();

    const timer=setTimeout(()=>{

      controller.abort();

    },15000);

    try{

      const result=await request(
        "logout",
        controller.signal
      );

      if(result==="OK" || result==="INVALID"){

        logoutConfirmedRef.current=true;

        onLogout();

        return;
      }

      setPhase("NETWORK_LOCK");

      setMessage(
        "Application access is locked. Server sign out is pending. Reconnect to the internet or retry Sign Out."
      );

    }finally{

      clearTimeout(timer);

      logoutRef.current=false;

      if(mountedRef.current){

        setLoggingOut(false);
      }
    }
  }

  // T7: Existing owner-authenticated, same-origin inbox. No client secret.
  const websiteInbox = useMemo(() => {
    const scopeKey = JSON.stringify([
      session.ownerId, session.businessId, session.branchId, session.binding
    ]);

    const currentScope = () => {
      const scope = getPaisaruleVerifiedNumberingScope();
      if (
        window.location.origin !== "https://paisarule.com" ||
        !mountedRef.current || logoutRef.current || logoutPendingRef.current ||
        cloudBusinessRef.current !== session.businessId ||
        !scope || scope.ownerId !== session.ownerId ||
        scope.businessId !== session.businessId ||
        scope.branchId !== session.branchId || scope.binding !== session.binding
      ) throw Error("NOTIFICATION_SCOPE_UNAVAILABLE");
      return scope.revision;
    };

    async function requestNotification(action: Record<string, unknown>, signal?: AbortSignal) {
      const revision = currentScope();
      if (signal?.aborted) throw Error("NOTIFICATION_REQUEST_CANCELLED");
      const controller = new AbortController();
      const cancel = () => controller.abort();
      signal?.addEventListener("abort", cancel, {once:true});
      const timer = window.setTimeout(cancel, 15000);
      try {
        const response = await fetch("/owner/notifications/customer", {
          method:"POST",
          credentials:"same-origin",
          redirect:"error",
          cache:"no-store",
          referrerPolicy:"no-referrer",
          headers:{
            "Content-Type":"application/json",
            "X-Paisarule-Session-Binding":session.binding
          },
          body:JSON.stringify(action),
          signal:controller.signal
        });
        if (response.status !== 200) throw Error("NOTIFICATION_REQUEST_DENIED");
        const payload = await response.json();
        if (
          controller.signal.aborted || signal?.aborted ||
          currentScope() !== revision ||
          payload?.success !== true ||
          !payload.data || typeof payload.data !== "object"
        ) throw Error("NOTIFICATION_RESPONSE_UNAVAILABLE");
        return payload.data;
      } finally {
        window.clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
      }
    }

    const api: NotificationInboxApi & CustomerNotificationApi = {
      async issueConsentOtp(customerId,consentConfirmed,signal) {

        if(!/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId))
          throw Error("INVALID_CUSTOMER_ID");

        return parseOtpIssue(
          await requestNotification({
            action:"otpIssue",
            customerId,
            consentConfirmed
          },signal)
        );
      },

      async verifyConsentOtp(customerId,challengeId,code,signal) {

        if(
          !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId) ||
          !/^[a-f0-9]{32}$/.test(challengeId) ||
          !/^\d{6}$/.test(code)
        ) throw Error("INVALID_CUSTOMER_OTP");

        return parseOtpVerify(
          await requestNotification({
            action:"otpVerify",
            customerId,
            challengeId,
            code
          },signal),
          customerId
        );
      },
      async list(input, signal) {
        const data = await requestNotification({action:"list", ...input}, signal);
        const counts = ["unreadCount","totalCount","sentCount","failedCount","deliveredCount"];
        if (!Array.isArray(data.rows) ||
          !counts.every(key => typeof data[key] === "string" &&
            /^\d+$/.test(data[key]) && Number.isSafeInteger(Number(data[key]))) ||
          !["today","keepFrom","selectedDate"].every(key =>
            typeof data[key] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data[key]))
        ) throw Error("NOTIFICATION_PAGE_INVALID");
        return data as NotificationPage;
      },
      async preference(customerId, signal) {

        if (!/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId)) {
          throw Error("INVALID_CUSTOMER_ID");
        }

        const data = await requestNotification(
          {action:"preference", customerId},
          signal
        );

        if (
          data.customerId !== customerId ||
          typeof data.enabled !== "boolean" ||
          typeof data.eligibleToEnable !== "boolean" ||
          typeof data.verificationRequired !== "boolean" ||
          !(
            data.registeredEmail === null ||
            typeof data.registeredEmail === "string"
          ) ||
          typeof data.revision !== "string" ||
          !/^\d+$/.test(data.revision)
        ) throw Error("INVALID_NOTIFICATION_PREFERENCE");

        for (const key of [
          "firstEnabledAt","lastEnabledAt","lastDisabledAt"
        ]) {
          if (
            data[key] !== null &&
            (
              typeof data[key] !== "string" ||
              !Number.isFinite(Date.parse(data[key]))
            )
          ) throw Error("INVALID_NOTIFICATION_TIMESTAMP");
        }

        return data as CustomerNotificationPreference;
      },

      async toggle(customerId, enabled) {

        if (
          !/^PAISA-CUS-(?!000000$)\d{6}$/.test(customerId) ||
          typeof enabled !== "boolean"
        ) throw Error("INVALID_NOTIFICATION_TOGGLE");

        const data = await requestNotification({
          action:"toggle",
          customerId,
          enabled
        });

        if (
          data.enabled !== enabled ||
          typeof data.changed !== "boolean" ||
          typeof data.revision !== "string" ||
          !/^\d+$/.test(data.revision)
        ) throw Error("NOTIFICATION_TOGGLE_NOT_CONFIRMED");
      },

      async markRead(notificationId) {
        const data = await requestNotification({action:"markRead",notificationId});
        if (data.status !== "READ") throw Error("NOTIFICATION_READ_NOT_CONFIRMED");
        return {status:data.status};
      },
      async markAllRead() {
        const data = await requestNotification({action:"markAllRead"});
        if (data.status !== "READ") throw Error("NOTIFICATION_READ_NOT_CONFIRMED");
        return {status:data.status};
      }
    };
    return {api, scopeKey};
  }, [session.ownerId, session.businessId, session.branchId, session.binding]);

  // Only Reception may navigate on website inspection shortcuts.
  // Never abandon a draft, report, collection or other active workspace.
  useEffect(() => {
    if (phase !== "READY" || page !== "reception") return;
    const onShortcut = () => {
      if (cloudBusinessRef.current && !logoutRef.current && !logoutPendingRef.current) {
        setMessage("");
        setPage("settings");
      }
    };
    window.addEventListener("PAISARULE_WEB_INSPECTION_SHORTCUT", onShortcut);
    return () => window.removeEventListener("PAISARULE_WEB_INSPECTION_SHORTCUT", onShortcut);
  }, [phase, page]);

  // PAISARULE_R88H14R2A
  if(phase!=="READY"){

    const usePremiumSessionLoader =
      String(phase)==="CHECKING";

    if(usePremiumSessionLoader){
      return (
        <GlobalLoadingOverlay
          message="Loading PAISARULE..."
        />
      );
    }

    return (

      <main style={{

        minHeight:"100dvh",

        display:"grid",

        placeItems:"center",

        padding:24,

        background:"#101827",

        color:"#ffffff"

      }}>

        <section style={{
    width:"100%",
    maxWidth:420,
    boxSizing:"border-box",
    padding:"32px 24px",
    textAlign:"center",
    borderRadius:24,
    border:"1px solid rgba(255,255,255,0.12)",
    background:"rgba(255,255,255,0.035)",
    boxShadow:"0 24px 64px rgba(0,0,0,0.24)"
  }}>

          <h2 style={{
    margin:"0 0 24px",
    fontSize:28,
    fontWeight:800,
    letterSpacing:"0.06em",
    color:"var(--finora-theme-brand-accent, #D4AF37)"
  }}>PAISARULE</h2>
    <div aria-hidden="true" style={{
      width:64,
      height:64,
      display:"flex",
      alignItems:"center",
      justifyContent:"center",
      margin:"0 auto 20px",
      borderRadius:"50%",
      background:"rgba(255,255,255,0.06)",
      color:"var(--finora-theme-brand-accent, #D4AF37)"
    }}>
      {phase === "CHECKING" ? (
  <svg width="44" height="44"
    viewBox="0 0 48 48"
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="24" cy="24" r="21"
      strokeWidth="2"
      opacity="0.18"
    />
    <path d="M24 3 A21 21 0 0 1 45 24"
      strokeWidth="2.5"
    >
      <animateTransform
        attributeName="transform"
        type="rotate"
        from="0 24 24"
        to="360 24 24"
        dur="1.1s"
        repeatCount="indefinite"
      />
    </path>
    <path
      d="M24 11 L34 16 V24 Q34 33 24 38 Q14 33 14 24 V16 Z"
      strokeWidth="1.8"
    />
    <rect x="20" y="22" width="8"
      height="8" rx="1.5"
      strokeWidth="1.5"
    />
    <path d="M21.5 22 V19.5 A2.5 2.5 0 0 1 26.5 19.5 V22"
      strokeWidth="1.5"
    />
  </svg>
) : (
<svg width="30" height="30" viewBox="0 0 24 24"
        fill="none" stroke="currentColor"
        strokeWidth="1.6" strokeLinecap="round"
        strokeLinejoin="round">
        <path d="M20 16.5a4.5 4.5 0 0 0-2-8.5h-1.1A6 6 0 1 0 5 17h2"/>
        <path d="m10 14 6 6M16 14l-6 6"/>
      </svg>
)}
    </div>


          <p>
            {
              loggingOut
                ?"Signing out securely..."
                :phase==="CHECKING"
                  ?"Verifying Session..."
                  :phase==="SESSION_LOCK"
                    ?"Session Verification Failed"
                    :"Connection unavailable. Please retry."
            }
          </p>

          {message && <p role="status">{message}</p>}

          {!loggingOut && !logoutPendingRef.current && phase==="NETWORK_LOCK" && (

            <button style={{
    display:"block",
    width:"100%",
    minHeight:48,
    marginTop:24,
    padding:"12px 20px",
    borderRadius:12,
    border:"1px solid var(--finora-theme-brand-accent, #D4AF37)",
    background:"var(--finora-theme-brand-accent, #D4AF37)",
    color:"#101827",
    fontFamily:"inherit",
    fontSize:15,
    fontWeight:700,
    lineHeight:1.4,
    cursor:"pointer",
    boxShadow:"0 6px 18px rgba(0,0,0,0.18)"
  }}
              type="button"
              onClick={()=>{

                setPhase("CHECKING");

                setRetry(value=>value+1);
              }}
            >
              Retry Connection
            </button>
          )}

          {!loggingOut && phase!=="CHECKING" && (

            <button style={{
    display:"block",
    width:"100%",
    minHeight:48,
    marginTop:12,
    padding:"12px 20px",
    borderRadius:12,
    border:"1px solid #657084",
    background:"transparent",
    color:"#F1F5F9",
    fontFamily:"inherit",
    fontSize:15,
    fontWeight:600,
    lineHeight:1.4,
    cursor:"pointer"
  }}
              type="button"
              onClick={()=>void logout()}
            >
              Sign Out
            </button>
          )}

        </section>

      </main>
    );
  }

  return (

    <div style={{

      width:"100%",

      height:"100dvh",

      minHeight:0,

      overflow:"hidden"

    }}>

      <AppShell
            cloudBusinessName={session.businessName ?? ""}
            cloudBusinessDate={
              (page === "loans"
                ? cloudLoanBusinessDate
                : page === "collections" && collectionStudioOpen
                  ? cloudCollectionBusinessDate
                  : undefined) ?? (
                session.loginAt
                ? (() => {
                    const parts = new Intl.DateTimeFormat(
                      "en-CA",
                      {
                        timeZone: "Asia/Kolkata",
                        year: "numeric",
                        month: "2-digit",
                        day: "2-digit"
                      }
                    ).formatToParts(
                      new Date(session.loginAt)
                    );

                    const part = (type: string) =>
                      parts.find(item => item.type === type)?.value ?? "";

                    return `${part("year")}-${part("month")}-${part("day")}`;
                  })()
                : undefined
              )
            }

        cloudPreview={true}

        page={page}

        pageRefreshKey={pageRefreshKey}

        canGoBack={
          page === "customerDepartment" ||
          page === "loans" ||
          page === "collections" ||
          page === "accounts" ||
          page === "reports" || page === "settings"
        }

        onBack={()=>{

          if (page === "reports" || page === "settings") {

            navigateCloudPage("reception");
            return;
          }

          if (page === "accounts") {

            navigateCloudPage("reception");
            return;
          }

          if (page === "collections") {

            if (
              window.sessionStorage.getItem(
                "finora:receipt-page:collections"
              ) === "1"
            ) {

              window.sessionStorage.removeItem(
                "finora:receipt-page:collections"
              );

              setCollectionsRefreshKey(
                (previous) => previous + 1
              );

              return;
            }

            if (collectionStudioOpen) {

              setCollectionStudioOpen(false);

              setCollectionsRefreshKey(
                (previous) => previous + 1
              );

              return;
            }

            navigateCloudPage("reception");
            return;
          }

          if (page === "loans") {

            if (
              window.sessionStorage.getItem(
                "finora:receipt-page:loans"
              ) === "1"
            ) {

              window.sessionStorage.removeItem(
                "finora:receipt-page:loans"
              );

              setLoansRefreshKey(
                previous => previous + 1
              );

              return;
            }

            const loansBackEvent = new CustomEvent(
              "FINORA_V2_LOANS_GLOBAL_BACK",
              { cancelable: true }
            );

            if (!window.dispatchEvent(loansBackEvent)) {
              return;
            }

            navigateCloudPage("reception");
            return;
          }
          if (
            page==="customerDepartment" &&
            customerWorkDeskOpenRef.current &&
            !customerWizardOpenRef.current
          ) {

            window.dispatchEvent(
              new CustomEvent(
                "PAISARULE_CUSTOMER_WORKDESK_BACK"
              )
            );

            return;
          }

          if (
            page==="customerDepartment" &&
            customerWizardOpenRef.current
          ) {
            window.dispatchEvent(
              new CustomEvent(
                "FINORA_CUSTOMER_WIZARD_GLOBAL_BACK"
              )
            );
            return;
          }

          navigateCloudPage("reception");
        }}

        onNavigate={navigateCloudPage}

        onRefreshCurrentPage={handleRefreshCurrentPage}

        onLogout={()=>void logout()}

        notificationInbox={websiteInbox}

        onWalletClick={()=>{

          setMessage(
            "Subscription and payment integration is pending."
          );
        }}

      >

        {message && (

          <p role="status" style={{

            margin:0,

            padding:12,

            textAlign:"center"

          }}>

            {message}

          </p>
        )}

        <Suspense fallback={
          page === "settings" ? (
            <div
              role="status"
              aria-live="polite"
              style={{
                padding: 16,
                textAlign: "center"
              }}
            >
              Loading settings...
            </div>
          ) : (
            <GlobalLoadingOverlay message="Loading workspace..." />
          )
        }>
{page==="customerDepartment" ? (

          <CustomerNotificationApiContext.Provider value={websiteInbox.api}>
            <CustomerDepartment
              authenticatedCloud={true}
              companyName={session.businessName ?? ""}
            />
          </CustomerNotificationApiContext.Provider>

        ) : page === "loans" ? (

          <LoansPage
            key={loansRefreshKey}
            authenticatedCloud={true}
            resumeGoldHint={goldResumeHintRef.current}
            onConsumeGoldResumeHint={hint => {
              if (goldResumeHintRef.current === hint) {
                goldResumeHintRef.current = null;
              }
            }}
          />

        ) : page === "collections" ? (

          collectionStudioOpen ? (

            <CollectionStudioPage />

          ) : (

            <CollectionsOffice
              key={collectionsRefreshKey}
              collectionCreateDisabled={false}
            />

          )

        ) : page === "accounts" ? (

          <AccountsOffice />

        ) : page === "settings" ? (

          <SettingsPage cloudBinding={session.binding} />

        ) : page === "reports" ? (

          <ReportsPage />

        ) : (

          <>
            <PaisaruleSettingsModulePrefetch />
            <ReceptionPage
              cloudOwnerName={session.ownerName ?? ""}

          onNavigate={navigateCloudPage}

          footerOverride={

            <PaisaruleCloudFooter
              expiresAt={expiresAt}
            />
          }
        />
          </>

        )}

      </Suspense>
</AppShell>

    </div>
  );
}

/**
 * PAISARULE R199S31
 * Warm the Settings code after Reception renders.
 * No business data reads, writes or authentication bypass.
 */
function PaisaruleSettingsModulePrefetch() {
  useEffect(() => {
    let active = true;

    // PAISARULE TASK5 EXPRESS-3I
    // Code-only warmup. Existing lazy navigation is preserved.
    // No department component is mounted by this operation.
    const loaders = [
      loadCustomerDepartment,
      loadLoansPage,
      loadCollectionsOffice,
      loadAccountsOffice,
      loadReportsPage,
      loadSettingsPage,
      loadCollectionStudioPage,
    ];

    async function warmDepartments(): Promise<void> {
      for (const load of loaders) {
        if (!active) return;

        try {
          await load();
        } catch {
          // Normal lazy navigation remains available.
        }
      }
    }

    void warmDepartments();

    return () => {
      active = false;
    };
  }, []);

  return null;
}
