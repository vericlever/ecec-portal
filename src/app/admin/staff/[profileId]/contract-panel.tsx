"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ReportDownloadButton } from "@/app/reports/report-download-button";
import type { ContractKind, ContractRow } from "@/lib/contracts";
import { renewalState, executionState } from "@/lib/contracts";
import {
  uploadContract,
  deleteContract,
  signOwnContract,
  countersignContract,
  regenerateSignedCopy,
  archiveAgreement,
} from "./actions";
import { fmtDate as fmtDateOnly, fmtDateTime } from "@/lib/format-date";
import { contractDueDate, dueSignoffPhrase, isOverdue } from "@/lib/signoff-clock";
import { SignForm } from "@/components/sign-form";
import { PDF_ONLY_STATEMENT } from "@/lib/signing/validate-pdf";

// start_date/expiry_date are plain calendar dates (Step 43), never
// timezone-converted; this just adds the null-handling the shared helper
// doesn't need to care about.
function fmtDate(v: string | null) {
  if (!v) return "—";
  return fmtDateOnly(v);
}

function RenewalBadge({ contract }: { contract: ContractRow }) {
  const state = renewalState(contract);
  if (state.bucket === "none" || state.bucket === "ok") return null;
  const text =
    state.bucket === "expired"
      ? `Expired ${fmtDate(contract.expiry_date)}`
      : `Renewal due — ${state.daysLeft} ${state.daysLeft === 1 ? "day" : "days"} left`;
  return (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
      {text}
    </span>
  );
}

// Inline PDF preview. Phones (Android Chrome in particular) cannot render a PDF
// inside a page and show a grey "Open" placeholder whose link is the
// short-lived signed storage URL the iframe resolved to - it expires after two
// minutes, so tapping it later gives an "InvalidJWT" error. Below the md
// breakpoint show a plain button instead; it goes through /api/documents each
// time, which mints a fresh link on every tap.
function PdfPreview({ documentId, title }: { documentId: string; title: string }) {
  const href = `/api/documents/${documentId}?inline=1`;
  return (
    <>
      <iframe
        src={href}
        className="mt-2 hidden h-80 w-full rounded-md border border-slate-200 md:block"
        title={title}
      />
      <div className="mt-2 md:hidden">
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="block rounded-md border border-slate-300 bg-slate-50 px-3 py-3 text-center text-sm font-medium text-slate-800"
        >
          Open document to read it
        </a>
        <p className="mt-1 text-xs text-slate-500">
          This is for reading only. Do not sign inside your phone&apos;s PDF or
          Drive app - come back to this page and sign in the signature box
          below.
        </p>
      </div>
    </>
  );
}

type Common = {
  kind: ContractKind;
  canManage: boolean;
  canSign: boolean;
  timezone: string;
  paused: boolean;
  pausedDaysBanked: number;
};

// One active contract or agreement: its details, the signing controls and the
// signed copy. Rendered once for an employment contract, once per agreement
// for "other" agreements (a person can hold several at a time).
function ActiveItem({ item, ...c }: { item: ContractRow } & Common) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const isOther = c.kind === "other";
  const nameLow = isOther ? "agreement" : "contract";

  const execution = executionState(item);
  const due = contractDueDate(item.created_at, c.pausedDaysBanked);
  const signOverdue = !item.signed_at && !c.paused ? isOverdue(due) : false;

  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r.ok) router.refresh();
      else setError(r.error);
    });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-slate-800">
          {isOther
            ? item.title
            : item.period_type === "fixed"
              ? "Fixed period"
              : "No fixed period"}
        </span>
        {!isOther && <RenewalBadge contract={item} />}
      </div>
      <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-0.5 text-sm">
        <dt className="text-slate-500">{isOther ? "Date of agreement" : "Start date"}</dt>
        <dd className="text-slate-800">{fmtDate(item.start_date)}</dd>
        {!isOther && item.period_type === "fixed" && (
          <>
            <dt className="text-slate-500">Length</dt>
            <dd className="text-slate-800">{item.duration_months} months</dd>
            <dt className="text-slate-500">Expiry</dt>
            <dd className="text-slate-800">{fmtDate(item.expiry_date)}</dd>
          </>
        )}
        {item.notes && (
          <>
            <dt className="text-slate-500">Notes</dt>
            <dd className="text-slate-800">{item.notes}</dd>
          </>
        )}
        <dt className="text-slate-500">Signed by staff member</dt>
        <dd
          className={
            item.signed_at
              ? "text-slate-800"
              : signOverdue
                ? "font-medium text-red-700"
                : "text-slate-800"
          }
        >
          {item.signed_at
            ? `${item.signed_name ?? "Yes"} · ${fmtDateTime(item.signed_at, c.timezone)}`
            : c.paused
              ? "Not signed yet · Paused"
              : `Not signed yet · ${dueSignoffPhrase(due)}`}
        </dd>
        <dt className="text-slate-500">Countersigned</dt>
        <dd className="text-slate-800">
          {item.countersigned_at
            ? `${item.countersigned_name ?? "Yes"} · ${fmtDateTime(item.countersigned_at, c.timezone)}`
            : "Not yet"}
        </dd>
      </dl>

      {execution === "executed" && (
        <p className="mt-2 rounded-md border border-green-200 bg-green-50 p-2.5 text-sm text-green-800">
          Fully executed - signed by both parties.
        </p>
      )}

      {!item.signed_at && item.document_id && (
        <PdfPreview
          documentId={item.document_id}
          title={`${item.title ?? "Contract"} preview`}
        />
      )}

      {c.canSign && !item.signed_at && (
        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-3">
          <p className="mb-2 text-sm text-amber-900">
            Sign to read and accept this {nameLow}.
          </p>
          <p className="mb-2 text-xs text-amber-900">
            Draw your signature in the box below, type your name and tick the
            box. Marking or drawing on the PDF itself does not sign it.
          </p>
          <SignForm
            pending={pending}
            submitLabel={`I have read this ${nameLow} and I accept it`}
            onSign={({ name, signatureDataUrl }) =>
              run(() => signOwnContract(item.id, name, signatureDataUrl))
            }
          />
        </div>
      )}

      {c.canManage && item.signed_at && !item.countersigned_at && (
        <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-3">
          <p className="mb-2 text-sm text-slate-700">Countersign this {nameLow}.</p>
          <SignForm
            pending={pending}
            submitLabel="Countersign"
            onSign={({ name, signatureDataUrl }) =>
              run(() => countersignContract(item.id, name, signatureDataUrl))
            }
          />
        </div>
      )}

      {item.signed_at && (
        <div className="mt-2">
          {item.signed_copy_document_id ? (
            <PdfPreview
              documentId={item.signed_copy_document_id}
              title={`Signed ${nameLow} preview`}
            />
          ) : (
            <p className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-500">
              Signed copy being prepared - refresh in a moment.
              {c.canManage && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => regenerateSignedCopy(item.id))}
                  className="ml-2 text-slate-700 underline hover:text-slate-900"
                >
                  Try again
                </button>
              )}
            </p>
          )}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        {item.signed_copy_document_id ? (
          <a
            href={`/api/documents/${item.signed_copy_document_id}`}
            className="font-medium text-slate-900 underline hover:text-slate-700"
          >
            Download signed {nameLow}
          </a>
        ) : null}
        {item.document_id ? (
          <a
            href={`/api/documents/${item.document_id}`}
            className="text-slate-700 underline hover:text-slate-900"
          >
            {item.signed_copy_document_id ? "Original as uploaded" : `Download ${nameLow}`}
          </a>
        ) : (
          <span className="text-amber-700">No document on file</span>
        )}
        {!isOther && !item.signed_copy_document_id && (
          <ReportDownloadButton
            href={`/reports/contract?contract=${item.id}`}
            label="Print signature summary (PDF)"
            className="text-slate-700 underline hover:text-slate-900"
          />
        )}
        {c.canManage && isOther && execution === "executed" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => archiveAgreement(item.id))}
            className="text-xs text-slate-500 underline hover:text-slate-800"
          >
            Move to archive
          </button>
        )}
        {c.canManage && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => deleteContract(item.id))}
            className="text-xs text-slate-400 underline hover:text-slate-700"
          >
            Remove
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}

// An entry in the Archived list: read-only, for the staff member and for
// admins and HR managers alike. Shows the fully signed copy when there is one.
function ArchivedItem({
  item,
  kind,
  timezone,
  canManage,
}: {
  item: ContractRow;
  kind: ContractKind;
  timezone: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const isOther = kind === "other";
  const state = executionState(item);

  const status = item.signed_on_paper
    ? "Signed on paper"
    : state === "executed"
      ? `Signed by both parties${item.countersigned_at ? ` · ${fmtDateTime(item.countersigned_at, timezone)}` : ""}`
      : state === "awaiting_countersign"
        ? "Replaced before countersigning"
        : "Replaced before signing";

  const label = isOther
    ? `${item.title} · ${fmtDate(item.start_date)}`
    : `${fmtDate(item.start_date)} – ${item.period_type === "fixed" ? fmtDate(item.expiry_date) : "no fixed period"}`;

  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
      <span className="min-w-0 text-slate-700">
        {label}
        <span className="ml-2 text-xs text-slate-400">{status}</span>
      </span>
      <span className="flex items-center gap-3">
        {item.signed_copy_document_id && (
          <a
            href={`/api/documents/${item.signed_copy_document_id}`}
            className="text-slate-700 underline hover:text-slate-900"
          >
            Signed copy
          </a>
        )}
        {item.document_id && (
          <a
            href={`/api/documents/${item.document_id}`}
            className="text-slate-500 underline hover:text-slate-800"
          >
            {item.signed_on_paper ? "Scanned copy" : "Original"}
          </a>
        )}
        {canManage && item.signed_on_paper && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await deleteContract(item.id);
                if (r.ok) router.refresh();
                else setError(r.error);
              })
            }
            className="text-xs text-slate-400 underline hover:text-slate-700"
          >
            Remove
          </button>
        )}
      </span>
      {error && <span className="basis-full text-sm text-red-600">{error}</span>}
    </li>
  );
}

export function ContractPanel({
  profileId,
  contracts,
  canManage,
  canSign = false,
  timezone,
  paused = false,
  pausedDaysBanked = 0,
  kind = "contract",
}: {
  // "other" renders "Other countersigned agreements" (IFA and so on, migrations
  // 0097/0098): the same upload, sign, countersign and signed-copy flow as a
  // contract, but several can be active at once, each with its own title, and
  // none has a period, expiry or renewal.
  kind?: ContractKind;
  profileId: string;
  contracts: ContractRow[];
  canManage: boolean;
  // The owner viewing their own record (the onboarding page) can sign.
  canSign?: boolean;
  timezone: string;
  // Step 44 pause/leave - this person's own clock, frozen either way.
  paused?: boolean;
  pausedDaysBanked?: number;
}) {
  const router = useRouter();
  const isOther = kind === "other";
  const nameLow = isOther ? "agreement" : "contract";
  const [showForm, setShowForm] = useState(false);
  const [periodType, setPeriodType] = useState<"fixed" | "no_fixed_period">("fixed");
  const [paper, setPaper] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const actives = contracts.filter((c) => !c.superseded_at);
  const archived = contracts
    .filter((c) => c.superseded_at)
    .sort((a, b) => b.start_date.localeCompare(a.start_date));

  const onSubmit = (form: HTMLFormElement) => {
    start(async () => {
      setError(null);
      const r = await uploadContract(profileId, new FormData(form), kind);
      if (r.ok) {
        setShowForm(false);
        setPaper(false);
        form.reset();
        router.refresh();
      } else {
        setError(r.error);
      }
    });
  };

  const common: Common = { kind, canManage, canSign, timezone, paused, pausedDaysBanked };

  return (
    <div className="mt-2 space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      {actives.length === 0 && (
        <p className="text-sm text-slate-500">
          {isOther ? "No agreements awaiting signature or on file." : "No contract on file."}
        </p>
      )}
      {actives.map((item, i) => (
        <div key={item.id} className={i > 0 ? "border-t border-slate-100 pt-3" : undefined}>
          <ActiveItem item={item} {...common} />
        </div>
      ))}

      {archived.length > 0 && (
        <details className="border-t border-slate-100 pt-3 text-sm">
          <summary className="cursor-pointer text-slate-500">
            Archived {isOther ? "agreements" : "contracts"} ({archived.length})
          </summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {archived.map((c) => (
              <ArchivedItem key={c.id} item={c} kind={kind} timezone={timezone} canManage={canManage} />
            ))}
          </ul>
        </details>
      )}

      {canManage && !showForm && (
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          {isOther ? "Add agreement" : actives.length > 0 ? "Replace contract" : "Upload contract"}
        </button>
      )}

      {canManage && showForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(e.currentTarget);
          }}
          className="space-y-3 border-t border-slate-100 pt-3 text-sm"
        >
          {!isOther && actives.length > 0 && (
            <p className="text-xs text-slate-500">
              Uploading a new contract keeps the current one as history and makes
              this the active period.
            </p>
          )}
          {isOther && (
            <>
              <p className="text-xs text-slate-500">
                The staff member signs it in Vericlever, then it needs
                countersigning. Tick the box below instead to file a copy that
                was already signed on paper.
              </p>
              <label className="block">
                <span className="text-slate-600">Name of agreement</span>
                <input
                  type="text"
                  name="title"
                  required
                  maxLength={120}
                  placeholder="e.g. IFA 2026"
                  className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1"
                />
              </label>
            </>
          )}
          <label className="block">
            <span className="text-slate-600">
              {isOther ? "Agreement document" : "Executed contract document"}
            </span>
            <input
              type="file"
              name="file"
              required
              accept=".pdf"
              className="mt-1 block w-full text-sm"
            />
            <span className="mt-1 block text-xs text-slate-400">{PDF_ONLY_STATEMENT}</span>
          </label>
          <label className="block">
            <span className="text-slate-600">{isOther ? "Date of agreement" : "Start date"}</span>
            <input
              type="date"
              name="start_date"
              required
              className="mt-1 block rounded-md border border-slate-300 px-2 py-1"
            />
          </label>
          {isOther && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                name="signed_on_paper"
                checked={paper}
                onChange={(e) => setPaper(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-slate-600">
                Already signed on paper - file as an archived copy
                <span className="block text-xs text-slate-400">
                  Goes straight to Archived. Nobody is asked to sign it, and the
                  staff member can still see it.
                </span>
              </span>
            </label>
          )}
          {!isOther && (
            <fieldset>
              <span className="text-slate-600">Contract period</span>
              <div className="mt-1 flex gap-4">
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="period_type"
                    value="fixed"
                    checked={periodType === "fixed"}
                    onChange={() => setPeriodType("fixed")}
                  />
                  Fixed period
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="radio"
                    name="period_type"
                    value="no_fixed_period"
                    checked={periodType === "no_fixed_period"}
                    onChange={() => setPeriodType("no_fixed_period")}
                  />
                  No fixed period
                </label>
              </div>
            </fieldset>
          )}
          {!isOther && periodType === "fixed" && (
            <label className="block">
              <span className="text-slate-600">Length in months</span>
              <input
                type="number"
                name="duration_months"
                min={1}
                step={1}
                required
                className="mt-1 block w-24 rounded-md border border-slate-300 px-2 py-1"
              />
              <span className="ml-2 text-xs text-slate-500">
                Expiry is calculated from the start date and this length.
              </span>
            </label>
          )}
          <label className="block">
            <span className="text-slate-600">Notes (optional)</span>
            <textarea
              name="notes"
              rows={2}
              className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1"
            />
          </label>
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:bg-slate-300"
            >
              {pending ? "Saving…" : paper ? "Save to archive" : `Save ${nameLow}`}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setPaper(false);
                setError(null);
              }}
              className="text-xs text-slate-500 underline"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
