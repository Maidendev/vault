import { SourceError, formatBytes, type ContentEstimate, type EntryRef } from "@maiden-vault/core";
import { useQuery } from "@tanstack/react-query";
import { CloudUpload, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { VaultHost } from "../host";
import { plural } from "../util";

// Content search: the estimate a person reads before any clip leaves the computer. It says
// how many clips, how much footage, how much is uploaded, about what it costs to keep, what
// is left out and why, and what is sent and where. Opening this sends nothing; only the
// Send button does.

const BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-button border border-border bg-raised px-3 text-[13px] enabled:hover:bg-accent disabled:opacity-50";

/** "2.5 hours", "12 minutes", "40 seconds". */
export function footageText(seconds: number): string {
  if (seconds >= 3600) {
    const hours = seconds / 3600;
    return `${hours >= 100 ? Math.round(hours).toLocaleString("en-US") : hours.toFixed(1)} hours`;
  }
  if (seconds >= 60) return plural(Math.round(seconds / 60), "minute", "minutes");
  return plural(Math.round(seconds), "second", "seconds");
}

/** "$14.63", or "under $0.01" for an amount too small to show. */
export function monthlyText(usd: number): string {
  if (usd <= 0) return "$0.00";
  if (usd < 0.01) return "under $0.01";
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface ContentSendDialogProps {
  host: VaultHost;
  folder: EntryRef;
  /** The folder's name, for the title. */
  name: string;
  onClose: () => void;
  onSent: (queued: number) => void;
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-button border border-border bg-background px-3 py-2">
      <dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt>
      <dd className="m-0 font-mono text-[15px] text-foreground">{value}</dd>
      {hint && <dd className="m-0 text-[11px] text-muted-foreground">{hint}</dd>}
    </div>
  );
}

export function ContentSendDialog({ host, folder, name, onClose, onSent }: ContentSendDialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  // Asked again every second while clip lengths are still being read.
  const query = useQuery({
    queryKey: ["contentEstimate", folder.volumeId, folder.path],
    queryFn: () => host.contentEstimate(folder),
    refetchInterval: (q) => (q.state.data?.measuring ? 1000 : false),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const estimate: ContentEstimate | null = query.data ?? null;
  const problem =
    failure ??
    (query.error
      ? query.error instanceof SourceError
        ? query.error.message
        : "The estimate couldn't be made."
      : null);
  const ready = estimate !== null && !estimate.measuring && estimate.clips > 0 && !sending;

  const send = async () => {
    if (!ready) return;
    setSending(true);
    setFailure(null);
    try {
      onSent((await host.contentSend(folder)).queued);
    } catch (e) {
      setFailure(e instanceof SourceError ? e.message : "The clips couldn't be sent.");
      setSending(false);
    }
  };

  // Escape closes; Tab stays inside the dialog. Enter does nothing: sending is a deliberate click.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [],
    );
    const first = focusable[0];
    const last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onKeyDown={onKeyDown}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-content-dialog
        className="flex max-h-[calc(100vh-32px)] w-[min(600px,100%)] flex-col rounded-card border border-popover-border bg-popover text-popover-foreground shadow-2xl shadow-black/60"
      >
        <div className="flex items-center gap-3 border-b border-popover-border px-4 py-3">
          <h2 id={titleId} className="m-0 min-w-0 truncate text-[15px] font-bold">
            Send clips for content search
          </h2>
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={name}>
            {name}
          </span>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 text-[13px]">
          {estimate === null && problem === null && (
            <p className="m-0 text-muted-foreground" role="status">
              Looking at the clips in this folder…
            </p>
          )}

          {estimate !== null && (
            <>
              {estimate.measuring && (
                <p className="m-0 text-muted-foreground" role="status" data-content-measuring>
                  Reading clip lengths: {estimate.measured.toLocaleString("en-US")} of{" "}
                  {estimate.found.toLocaleString("en-US")}. The numbers below grow until this is
                  done.
                </p>
              )}
              <dl className="m-0 grid grid-cols-2 gap-2" data-content-facts>
                <Fact
                  label="Clips to send"
                  value={estimate.clips.toLocaleString("en-US")}
                  hint={
                    estimate.sent > 0
                      ? `${plural(estimate.sent, "clip", "clips")} already sent`
                      : undefined
                  }
                />
                <Fact label="Footage" value={footageText(estimate.seconds)} />
                <Fact
                  label="Uploaded from this computer"
                  value={`about ${formatBytes(estimate.uploadBytes)}`}
                  hint="Small copies, not your originals"
                />
                <Fact
                  label="Kept at Twelve Labs"
                  value={`${estimate.monthlyUsd >= 0.01 ? "about " : ""}${monthlyText(estimate.monthlyUsd)} a month`}
                  hint="Covered by Maiden; an estimate, not a bill"
                />
              </dl>

              {estimate.left.length > 0 && (
                <div>
                  <p className="m-0 mb-1 text-xs font-semibold text-muted-foreground">Left out</p>
                  <ul className="m-0 list-none space-y-0.5 p-0 text-xs" data-content-left>
                    {estimate.left.map((item) => (
                      <li key={item.reason}>
                        {plural(item.count, "clip", "clips")}: {item.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!estimate.measuring && estimate.clips === 0 && (
                <p className="m-0 text-muted-foreground">
                  {estimate.found === 0
                    ? "There are no video clips in this folder yet. If Indexing was only just switched on, give it a moment and open this again."
                    : "There is nothing new to send from this folder."}
                </p>
              )}
            </>
          )}

          <div className="rounded-button border border-border bg-background px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            <p className="m-0 mb-1 font-semibold text-foreground">What is sent, and where</p>
            <p className="m-0">
              Maiden Vault makes a small copy of each clip (360 pixels on its short side, with its
              sound) and uploads it to Twelve Labs, a cloud service, which works out what is in it
              so you can search by description. Your original files are only read and stay where
              they are. File names, camera notes and locations are not sent.
            </p>
            <p className="m-0 mt-1.5">
              The copies stay at Twelve Labs until a clip&rsquo;s file is removed from this folder,
              or you choose Indexing ▸ Stop Indexing, which removes them.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-popover-border px-4 py-3">
          <p className="m-0 min-w-0 flex-1 basis-[200px] text-xs text-muted-foreground">
            {problem ? (
              <span className="text-error-text" role="alert">
                {problem}
              </span>
            ) : (
              "Nothing is sent until you press Send. You can pause it afterwards from the Indexing menu."
            )}
          </p>
          <button type="button" className={BUTTON} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!ready}
            data-content-send
            className="inline-flex h-8 items-center gap-1.5 rounded-button border border-primary-border bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground enabled:hover:brightness-110 disabled:opacity-50"
          >
            <CloudUpload size={14} aria-hidden="true" />
            {estimate && estimate.clips > 0
              ? `Send ${plural(estimate.clips, "clip", "clips")}`
              : "Send"}
          </button>
        </div>
      </div>
    </div>
  );
}
