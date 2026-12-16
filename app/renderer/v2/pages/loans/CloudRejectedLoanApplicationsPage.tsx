import {
  useEffect,
  useMemo,
  useState
} from "react";

import {
  ArrowLeft,
  RefreshCw
} from "lucide-react";

import StudioLayout from "../../components/common/layout/StudioLayout";

import {
  createVerifiedLoanDraftTransport
} from "../../storage/adapters/paisaruleCloudLoanDraftBinding.D521";

import { formatCurrency } from "../../utils/currency/formatCurrency";

import {
  applicationCardStyle,
  applicationGridStyle,
  backButtonStyle,
  cardActionsStyle,
  cardHeaderStyle,
  countStyle,
  customerStyle,
  errorStyle,
  filterBarStyle,
  headerStyle,
  headingGroupStyle,
  metaGridStyle,
  metaItemStyle,
  metaLabelStyle,
  metaValueStyle,
  pageStyle,
  reasonStyle,
  referenceStyle,
  refreshButtonStyle,
  searchInputStyle,
  stateStyle,
  statusBadgeStyle,
  subtitleStyle,
  summaryCardStyle,
  summaryGridStyle,
  summaryLabelStyle,
  summaryValueStyle,
  titleStyle
} from "./RejectedLoanApplicationsPage.styles";

type RejectedRecord = Readonly<{
  draftId: string;
  mode: "STANDARD";
  status: "REJECTED";
  currentStep: number;
  revision: number;
  customerId: string;
  requestedAmount: number;
  rejectionReason: string;
  rejectedAt: string;
  documentCount: number;
}>;

export default function CloudRejectedLoanApplicationsPage({
  onBack
}: {
  onBack: () => void;
}) {

  const [applications, setApplications] =
    useState<RejectedRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {

    const controller = new AbortController();

    let current = true;

    setApplications([]);
    setError("");
    setLoading(true);

    void (async () => {

      try {

        const result =
          await createVerifiedLoanDraftTransport()
            .listRejectedApplications(controller.signal);

        if (!current || controller.signal.aborted) {
          return;
        }

        // Every record was already validated by the
        // authenticated transport response validator.

        const records = result.data.applications;

        if (!Array.isArray(records)) {
          throw Error("INVALID_REJECTED_APPLICATIONS");
        }

        setApplications(
          records as RejectedRecord[]
        );

      } catch {

        if (!current || controller.signal.aborted) {
          return;
        }

        setApplications([]);

        setError(
          "Unable to load Cloud Rejected Applications. Please refresh."
        );

      } finally {

        if (current && !controller.signal.aborted) {
          setLoading(false);
        }
      }

    })();

    return () => {

      current = false;

      controller.abort();
    };

  }, [reload]);

  const filtered = useMemo(() => {

    const query = search.trim().toLowerCase();

    return applications.filter(item => [

      item.draftId,
      item.customerId,
      item.rejectionReason,
      item.status,
      item.mode,
      String(item.requestedAmount)

    ].join(" ").toLowerCase().includes(query));

  }, [applications, search]);

  const dateFormatter = new Intl.DateTimeFormat(
    "en-IN",
    {
      dateStyle: "medium",
      timeStyle: "short"
    }
  );

  return (
    <StudioLayout
      department="Loans"
      allowScroll={true}
      showHeader={false}
    >
      <main style={pageStyle}>

        <section style={headerStyle}>

          <div style={headingGroupStyle}>

            <h1 style={titleStyle}>
              Rejected Loan Applications
            </h1>

            <p style={subtitleStyle}>
              Review rejected Cloud Loan Applications.
            </p>

          </div>

          <button
            type="button"
            onClick={onBack}
            style={backButtonStyle}
          >
            <ArrowLeft size={16} />
            Back to Loans
          </button>

        </section>

        <section style={summaryGridStyle}>

          <article style={summaryCardStyle}>

            <span style={summaryLabelStyle}>
              Total Applications
            </span>

            <strong style={summaryValueStyle}>
              {loading || error ? "—" : applications.length}
            </strong>

          </article>

          <article style={summaryCardStyle}>

            <span style={summaryLabelStyle}>
              Rejected
            </span>

            <strong style={summaryValueStyle}>
              {loading || error ? "—" : applications.length}
            </strong>

          </article>

        </section>

        <section style={filterBarStyle}>

          <input
            type="search"
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search reference, customer ID or reason"
            autoComplete="off"
            style={searchInputStyle}
          />

          <div style={cardActionsStyle}>

            <span style={countStyle}>
              {loading || error ? "—" : filtered.length}
              {" "}Applications
            </span>

            <button
              type="button"
              disabled={loading}
              onClick={() => setReload(value => value + 1)}
              style={refreshButtonStyle}
            >
              <RefreshCw size={15} />

              {loading ? "Loading..." : "Refresh"}

            </button>

          </div>

        </section>

        {error ? (

          <div role="alert" style={errorStyle}>
            {error}
          </div>

        ) : loading ? (

          <div role="status" style={stateStyle}>
            Loading rejected Loan Applications...
          </div>

        ) : filtered.length === 0 ? (

          <div style={stateStyle}>
            {applications.length === 0
              ? "No rejected Loan Applications are available."
              : "No applications match this search."}
          </div>

        ) : (

          <section style={applicationGridStyle}>

            {filtered.map(item => (

              <article
                key={item.draftId}
                style={applicationCardStyle}
              >

                <div style={cardHeaderStyle}>

                  <div
                    style={referenceStyle}
                    title={item.draftId}
                  >
                    {item.draftId}
                  </div>

                  <span style={statusBadgeStyle("REJECTED")}>
                    REJECTED
                  </span>

                </div>

                <div style={customerStyle}>
                  {item.customerId}
                </div>

                <div style={metaGridStyle}>

                  <div style={metaItemStyle}>

                    <span style={metaLabelStyle}>
                      Requested Amount
                    </span>

                    <span style={metaValueStyle}>
                      {"₹ "}
                      {formatCurrency(item.requestedAmount)}
                    </span>

                  </div>

                  <div style={metaItemStyle}>

                    <span style={metaLabelStyle}>
                      Mode
                    </span>

                    <span style={metaValueStyle}>
                      {item.mode}
                    </span>

                  </div>

                  <div style={metaItemStyle}>

                    <span style={metaLabelStyle}>
                      Rejected At
                    </span>

                    <span style={metaValueStyle}>
                      {dateFormatter.format(
                        new Date(item.rejectedAt)
                      )}
                    </span>

                  </div>

                  <div style={metaItemStyle}>

                    <span style={metaLabelStyle}>
                      Documents
                    </span>

                    <span style={metaValueStyle}>
                      {item.documentCount}
                    </span>

                  </div>

                </div>

                <div style={reasonStyle}>

                  <strong>Reason: </strong>

                  {item.rejectionReason}

                </div>

              </article>

            ))}

          </section>

        )}

      </main>
    </StudioLayout>
  );
}