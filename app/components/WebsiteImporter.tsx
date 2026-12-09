'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { FieldError } from './FieldError';
import { PendingButton } from './PendingButton';
import { ReferenceMarkdown } from './ReferenceMarkdown';
import { RouteLoading } from './RouteLoading';
import { SourceDialogClose } from './SourceDialogClose';
import { useAnchoredPopover } from './use-anchored-popover';
import { useFieldValidation } from './use-field-validation';
import { websiteHostKey, websiteImportUrl, WEBSITE_LIMIT, type WebsiteAllowance, type WebsiteImportIssue, type WebsiteLink, type WebsiteMode, type WebsiteReview } from '@/lib/website-source';
import { WORKSPACE_MAX_INSTITUTION_LENGTH } from '@/lib/workspace/institutions';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';

import { workspaceInvalidatedEvent, workspaceRequestHeaders } from '@/app/workspace/client-api';

type ImportState = { draft: WebsiteReview | null; allowance: WebsiteAllowance; savedUrls: string[]; slots: number | null };

class ImportRequestError extends Error {
  constructor(message: string, readonly issue?: WebsiteImportIssue, readonly retryAt?: number, readonly checkStart = false) { super(message); }
}

function importError(error: unknown, fallback: string) {
  return error instanceof ImportRequestError ? error : new ImportRequestError(fallback);
}

type Props = {
  endpoint: string;
  assistToken?: string;
  workspaceKey?: string;
  workspaceId?: string;
  refresh?: { id: string; url: string };
  onClose: () => void;
  onSaved: (count: number) => Promise<unknown>;
};

const options: { mode: WebsiteMode; label: string }[] = [
  { mode: 'scrape', label: 'Import one page' },
  { mode: 'batch', label: 'Import a list of pages' },
  { mode: 'map', label: 'Find pages on a website' },
  { mode: 'crawl', label: 'Import a website section' },
];

export function WebsiteSourceText({ sheets }: { sheets: WorkspaceSheet[] }) {
  const text = sheets.flatMap(sheet => sheet.rows.map(row => row[sheet.headers.indexOf('Content')] ?? '')).join('\n\n');
  return <div className="website-source-text md-body" role="region" aria-label="Extracted website text" tabIndex={0}>
    <ReferenceMarkdown sourcePreview>{text}</ReferenceMarkdown>
  </div>;
}

function WebsiteDiscoveryResults({ links, cap, selected, savedUrls, busy, onSelect }: {
  links: WebsiteLink[];
  cap: number;
  selected: string[];
  savedUrls: string[];
  busy: boolean;
  onSelect: (url: string) => void;
}) {
  const [preview, setPreview] = useState<{ href: string; title: string; path?: string } | null>(null);
  const anchor = useRef<HTMLSpanElement | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const tooltip = useAnchoredPopover<HTMLDivElement>(anchor, Boolean(preview), 'start', preview?.href);

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!preview) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      clearTimeout(closeTimer.current);
      setPreview(null);
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [preview]);

  function showTitle(container: HTMLElement, address: URL, title: string) {
    clearTimeout(closeTimer.current);
    const text = container.querySelector<HTMLSpanElement>('.website-import-choice-title');
    const alreadyShortened = /(?:\.{3}|…)$/.test(title);
    if (!text || !alreadyShortened && text.scrollHeight <= text.clientHeight + 1) {
      setPreview(null);
      return;
    }
    anchor.current = text;
    setPreview({ href: address.href, title, path: alreadyShortened ? address.pathname : undefined });
  }

  function closeTitle(href: string) {
    setPreview(current => current?.href === href ? null : current);
  }

  function scheduleClose(href: string) {
    if (anchor.current?.closest('li')?.querySelector(':focus-visible')) return;
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => closeTitle(href), 150);
  }

  const pages = links.map(link => {
    const address = new URL(link.url);
    const title = link.title.replace(/\s+/g, ' ').trim();
    // Discovery uses the URL path as the fallback title.
    return { address, title: title === address.pathname || title === address.href ? '' : title };
  });
  const titleCounts = new Map<string, number>();
  for (const { title } of pages) {
    const key = title.toLowerCase();
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  const firstPage = pages[0];

  return <>
    <div className="website-import-discovery-heading">
      <h3>Choose pages to fetch</h3>
      {firstPage && <span className="website-import-muted">{websiteHostKey(firstPage.address.hostname)}</span>}
    </div>
    <p className="website-import-muted">
      {!firstPage ? 'No matching pages found. Try a different topic or URL.'
        : cap === 0 ? 'No credits left to fetch these pages.'
          : `Choose up to ${cap} ${cap === 1 ? 'page' : 'pages'}.`}
      {cap > 0 && selected.length > 0 && ` Fetching your selection uses up to ${selected.length} ${selected.length === 1 ? 'credit' : 'credits'}.`}
    </p>
    {firstPage && <ul className="website-import-checklist" role="list">
      {pages.map(({ address, title }) => {
        const { href, pathname } = address;
        const duplicateTitle = Boolean(title && (titleCounts.get(title.toLowerCase()) ?? 0) > 1);
        const label = title || (pathname === '/' ? 'Home page' : pathname);
        const alreadySaved = savedUrls.includes(href);
        const checked = selected.includes(href);
        return <li key={href}
          onFocus={event => { if (event.target.matches(':focus-visible')) showTitle(event.currentTarget, address, label); }}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) closeTitle(href); }}>
          <label className="website-import-choice"
            onPointerEnter={event => { if (event.pointerType === 'mouse') showTitle(event.currentTarget, address, label); }}
            onPointerLeave={event => { if (event.pointerType === 'mouse') scheduleClose(href); }}>
            <span className="website-import-choice-checkbox">
              <input type="checkbox" checked={checked}
                disabled={busy || !checked && (selected.length >= cap || alreadySaved)}
                onChange={() => onSelect(href)} />
            </span>
            <span className="website-import-choice-text">
              <span className="website-import-choice-title">{label}</span>
              {duplicateTitle && <span className="website-import-choice-path website-import-muted" title={pathname}>{pathname}</span>}
              {alreadySaved && <span className="website-import-choice-meta website-import-muted">Already saved</span>}
            </span>
          </label>
          <a className="website-import-open-page" href={href} target="_blank" rel="noopener noreferrer"
            aria-label={`Open ${label}${duplicateTitle ? ` (${pathname})` : ''}`} title="Open page">
            <ExternalReferenceIcon />
          </a>
        </li>;
      })}
    </ul>}
    {preview && <div key={preview.href} ref={tooltip} className="desk-nav-disclosure-panel website-import-title-tooltip"
      aria-hidden="true" onPointerEnter={() => clearTimeout(closeTimer.current)} onPointerLeave={() => scheduleClose(preview.href)}>
      {preview.title}
      {preview.path && <span className="website-import-url website-import-muted">{preview.path}</span>}
    </div>}
  </>;
}

export function WebsiteImporter({ endpoint, assistToken, workspaceKey, workspaceId, refresh, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, setState] = useState<ImportState>();
  const [busy, setBusy] = useState<'load' | 'start' | 'save' | 'discard' | null>('load');
  const [mode, setMode] = useState<WebsiteMode>('scrape');
  const [url, setUrl] = useState('');
  const [urls, setUrls] = useState('');
  const [topic, setTopic] = useState('');
  const [institution, setInstitution] = useState('');
  const [crawlLimit, setCrawlLimit] = useState('5');
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<ImportRequestError | null>(null);
  const [pollAgain, setPollAgain] = useState(0);
  const [savedThisVisit, setSavedThisVisit] = useState(0);
  const draft = state?.draft;
  const limit = state?.slots === null ? WEBSITE_LIMIT.adminJob : WEBSITE_LIMIT.demoJob;
  const listedUrls = urls.split(/\r?\n/).map(value => value.trim()).filter(Boolean);
  const sharedCredits = state?.allowance.site ?? 0;
  const workspaceCredits = state?.allowance.workspace;
  const available = Math.min(sharedCredits, workspaceCredits ?? Infinity);
  const requestLimit = Math.min(limit, available);
  const startUrl = mode === 'batch' ? null : websiteImportUrl(url);
  const invalidUrl = mode === 'batch' ? listedUrls.findIndex(value => !websiteImportUrl(value)) : -1;
  const pages = Number(crawlLimit);
  const validation = useFieldValidation({
    url: !url.trim() ? 'Enter a website URL.'
      : !startUrl ? 'Enter a public HTTPS page URL without query parameters.'
        : mode === 'crawl' && startUrl.pathname === '/' ? 'Enter a section URL such as /admissions/.' : undefined,
    urls: !listedUrls.length ? 'Enter at least one page URL.'
      : requestLimit > 0 && listedUrls.length > requestLimit ? `Enter ${requestLimit} URLs or fewer for this import.`
        : invalidUrl >= 0 ? `URL ${invalidUrl + 1} must be a public HTTPS page without query parameters.` : undefined,
    topic: topic.trim().length > 100 ? 'Use 100 characters or fewer.' : undefined,
    crawlLimit: requestLimit > 0 && (!Number.isInteger(pages) || pages < 1 || pages > requestLimit)
      ? `Enter a whole number from 1 to ${requestLimit}.` : undefined,
    institution: institution.trim().length > WORKSPACE_MAX_INSTITUTION_LENGTH || /[\x00-\x1f]/.test(institution.trim())
      ? `Use up to ${WORKSPACE_MAX_INSTITUTION_LENGTH} characters on one line.` : undefined,
  });

  const send = useCallback(async (body?: Record<string, unknown>, signal?: AbortSignal): Promise<ImportState> => {
    const response = await fetch(endpoint, {
      method: body ? 'POST' : 'GET', cache: 'no-store', signal,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...workspaceRequestHeaders({ assistToken, workspaceKey, workspaceId }),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch(() => null);
    if (!response) {
      const message = body?.action === 'start'
        ? 'We couldn’t confirm the import started. Check its status before trying again.'
        : 'Couldn’t reach Uni Desk. Try again shortly.';
      throw new ImportRequestError(message, 'temporary', undefined, body?.action === 'start');
    }
    const data = await response.json().catch(() => null);
    if (response.status === 401 && workspaceKey) window.dispatchEvent(new CustomEvent(workspaceInvalidatedEvent, { detail: workspaceKey }));
    if (!response.ok || !data) {
      const retryAt = Number.isSafeInteger(data?.retryAfter) && data.retryAfter > 0 ? Date.now() + data.retryAfter * 1000 : undefined;
      const issue = data?.issue ?? (response.status >= 500 ? 'temporary' : undefined);
      throw new ImportRequestError(data?.error ?? 'Could not complete the website import. Try again.', issue, retryAt,
        issue === 'temporary' && body?.action === 'start');
    }
    return data;
  }, [endpoint, assistToken, workspaceKey, workspaceId]);

  useEffect(() => { dialog.current?.showModal(); }, []);

  useEffect(() => {
    if (!error?.retryAt) return;
    const timer = setTimeout(() => setError(current => current === error
      ? new ImportRequestError(error.message, error.issue, undefined, error.checkStart) : current), Math.max(0, error.retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [error]);

  const load = useCallback((checkStart?: { previousDraftId?: string }) => {
    const controller = new AbortController();
    setBusy('load');
    setError(null);
    void send(undefined, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setState(result);
      if (checkStart && (!result.draft || result.draft.id === checkStart.previousDraftId)) {
        setError(new ImportRequestError('There’s no new import to review. You can try again.'));
      }
    }).catch(error => {
      if (!controller.signal.aborted) setError(importError(error, 'Could not check the website import. Try again.'));
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(null);
    });
    return controller;
  }, [send]);
  useEffect(() => {
    const controller = load();
    return () => controller.abort();
  }, [load]);

  const jobId = draft?.status === 'running' && busy !== 'discard' ? draft.id : undefined;
  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polling = false;
    let failures = 0;
    let nextPollAt = Date.now() + 2200;
    function schedule() {
      if (controller.signal.aborted || document.hidden || timer || polling || !Number.isFinite(nextPollAt)) return;
      timer = setTimeout(() => { timer = undefined; void poll(); }, Math.max(0, nextPollAt - Date.now()));
    }
    async function poll() {
      if (document.hidden) return;
      polling = true;
      nextPollAt = Infinity;
      try {
        const result = await send({ action: 'poll', id: jobId, response: 'progress' }, controller.signal);
        if (controller.signal.aborted) return;
        setState(current => current && current.draft?.id === jobId ? { ...current, draft: result.draft } : current);
        setError(null);
        failures = 0;
        if (result.draft?.status === 'running') nextPollAt = Date.now() + 3500;
      } catch (error) {
        if (controller.signal.aborted) return;
        const feedback = importError(error, 'Could not check import progress.');
        setError(feedback);
        if (feedback.issue === 'preview') {
          const result = await send(undefined, controller.signal).catch(() => null);
          if (result && !controller.signal.aborted) setState(result);
        }
        if ((feedback.issue === 'busy' || feedback.issue === 'temporary') && failures < 3) {
          nextPollAt = Math.max(feedback.retryAt ?? 0, Date.now() + 3500 * 2 ** failures);
          failures++;
        }
      } finally {
        polling = false;
        schedule();
      }
    }
    const onVisible = () => {
      if (!document.hidden) schedule();
      else { clearTimeout(timer); timer = undefined; }
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [jobId, send, pollAgain]);

  async function run(kind: 'start' | 'discard', body: Record<string, unknown>) {
    if (busy || kind === 'start' && error?.retryAt) return;
    setBusy(kind);
    setError(null);
    try {
      setState(await send(body));
      setSelected([]);
    } catch (error) {
      const feedback = importError(error, 'The import could not be updated.');
      setError(feedback);
      if (feedback.issue === 'preview') {
        const result = await send().catch(() => null);
        if (result) setState(result);
      }
    } finally {
      setBusy(null);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || error?.retryAt || !canStart || !validation.validateForm(event.currentTarget)) return;
    if (refresh) {
      void run('start', { action: 'start', sourceId: refresh.id });
    } else {
      void run('start', { action: 'start', mode, institution, url, urls: listedUrls, topic, limit: crawlLimit });
    }
  }

  function select(value: string) {
    setSelected(current => current.includes(value) ? current.filter(url => url !== value) : [...current, value]);
  }

  async function save() {
    if (!draft || busy) return;
    const chosen = draft.refresh ? draft.pages.map(page => page.url) : selected;
    if (!chosen.length) return;
    setBusy('save');
    setError(null);
    let applied = 0;
    try {
      // Persist each confirmed page before sending the next. A partial result
      // remains visible and the remaining pages can be retried.
      for (const [index, url] of chosen.entries()) {
        const result = await send({ action: 'save', id: draft.id, urls: [url], finish: index === chosen.length - 1 });
        applied++;
        setState(result);
        setSelected(value => value.filter(item => item !== url));
      }
      setSavedThisVisit(applied);
    } catch (error) {
      setError(importError(error, 'Some pages could not be saved.'));
      // Redis or the database may have confirmed the last page before the
      // connection dropped. Reload the review so the user can see the result.
      try {
        const result = await send();
        setState(result);
        setSelected(items => items.filter(item => !result.savedUrls.includes(item)));
      } catch { /* Keep the last confirmed review. */ }
    } finally {
      if (applied) await onSaved(applied).catch(() => {});
      setBusy(null);
    }
  }

  const reviewingRefresh = draft?.refresh?.id === refresh?.id && Boolean(draft?.refresh);
  const showDraft = draft && draft.status !== 'saved' && (draft.status === 'running' || !refresh && !draft.refresh || reviewingRefresh);
  const cap = showDraft && draft?.status === 'review' ? state?.slots ?? limit : requestLimit;
  const estimate = refresh || mode === 'scrape' || mode === 'map' ? 1 : mode === 'crawl' ? pages : listedUrls.length;
  const hasAllowance = available > 0;
  const canStart = hasAllowance && (refresh || state?.slots !== 0);
  const sameRefresh = draft?.pages[0]?.changed === false;
  const closeLocked = Boolean(busy && busy !== 'load');
  const retrySeconds = error?.retryAt ? Math.max(1, Math.ceil((error.retryAt - Date.now()) / 1000)) : null;

  return (
    <dialog ref={dialog} className="website-import-dialog" onClose={onClose} aria-labelledby={titleId}
      onCancel={event => { if (closeLocked) event.preventDefault(); }}>
      <header className="source-preview-heading source-dialog-heading">
        <h2 id={titleId}>{refresh ? 'Check for website updates' : 'Import website'}</h2>
        {workspaceCredits !== undefined && <span className="website-import-credits website-import-muted" role="status">
          {workspaceCredits} {workspaceCredits === 1 ? 'credit' : 'credits'} left
        </span>}
        <SourceDialogClose autoFocus disabled={closeLocked} onClick={() => dialog.current?.close()} />
      </header>
      {state && workspaceCredits === undefined && <p className="website-import-muted">
        {sharedCredits.toLocaleString('en-US')} of {WEBSITE_LIMIT.site.toLocaleString('en-US')} shared credits left this month
      </p>}
      {busy === 'load' && <RouteLoading>Loading import…</RouteLoading>}
      {error && <p className="workspace-error" role="alert">
        {error.message}
        {error.issue === 'busy' && (retrySeconds
          ? ` Try again in ${retrySeconds} ${retrySeconds === 1 ? 'second' : 'seconds'}.` : ' Try again.')}
      </p>}
      {!state && error && <button type="button" className="staff-button" onClick={() => load()}>Retry</button>}
      {state && error?.checkStart && draft?.status !== 'running' && !busy &&
        <button type="button" className="staff-button" onClick={() => load({ previousDraftId: draft?.id })}>Check import status</button>}

      {state && !showDraft && savedThisVisit > 0 && <p role="status">{savedThisVisit === 1 ? 'Website source saved.' : `${savedThisVisit} website sources saved.`}</p>}
      {state && !showDraft && <form onSubmit={start} className="website-import-fields" noValidate>
        {!refresh && <>
          <label>Import method
            <span className="website-import-select">
              <select value={mode} onChange={event => { setMode(event.target.value as WebsiteMode); validation.reset(); }} disabled={Boolean(busy)}>
                {options.map(option => <option key={option.mode} value={option.mode}>{option.label}</option>)}
              </select>
            </span>
          </label>
          {mode === 'batch' ? <div className="form-field">
            <label>Page URLs, one per line
              <textarea required rows={4} value={urls} disabled={Boolean(busy)} {...validation.fieldProps('urls', setUrls)} />
            </label>
            <FieldError {...validation.fieldError('urls')} />
          </div> : <div className="form-field">
            <label>{mode === 'crawl' ? 'Website section URL' : 'Website URL'}
              <input required type="url" value={url} disabled={Boolean(busy)} {...validation.fieldProps('url', setUrl)} />
            </label>
            <FieldError {...validation.fieldError('url')} />
          </div>}
          {mode === 'map' && <div className="form-field">
            <label>Topic (optional)
              <input value={topic} disabled={Boolean(busy)} placeholder="e.g. scholarships" {...validation.fieldProps('topic', setTopic)} />
            </label>
            <FieldError {...validation.fieldError('topic')} />
          </div>}
          {mode === 'crawl' && <div className="form-field">
            <label>Maximum pages to fetch
              <input type="number" required min={1} max={Math.max(1, requestLimit)} value={crawlLimit} disabled={Boolean(busy)}
                {...validation.fieldProps('crawlLimit', setCrawlLimit)} />
            </label>
            <FieldError {...validation.fieldError('crawlLimit')} />
          </div>}
          <div className="form-field">
            <label>Institution name (optional)
              <input value={institution} disabled={Boolean(busy)} {...validation.fieldProps('institution', setInstitution)} />
            </label>
            <FieldError {...validation.fieldError('institution')} />
          </div>
        </>}
        {refresh && <p className="website-import-url">{refresh.url}</p>}
        <p className="website-import-muted">Estimated maximum for this request: {estimate || 0} {estimate === 1 ? 'credit' : 'credits'}.
          {state.slots === 0 && !refresh && ' All five custom source slots are in use.'}
          {!hasAllowance && ' There is no remaining allowance for this action.'}
          {hasAllowance && estimate > available && ' This request exceeds the remaining allowance.'}
        </p>
        <PendingButton type="submit" className="desk-primary" pending={busy === 'start'}
          pendingLabel={refresh || mode === 'scrape' ? 'Loading preview…' : mode === 'map' ? 'Finding pages…' : 'Starting import…'}
          disabled={Boolean(busy || error?.retryAt) || !canStart}>
          {refresh ? 'Fetch latest page' : mode === 'map' ? 'Find pages' : mode === 'scrape' ? 'Preview page' : 'Start import'}
        </PendingButton>
      </form>}

      {showDraft && draft.status === 'running' && <>
        {!error && <RouteLoading>{draft.total ? `Fetching pages · ${draft.completed ?? 0} of ${draft.total}` : 'Fetching pages…'}</RouteLoading>}
        <p className="website-import-muted website-import-running-note">You can close this window and return to review the results.</p>
        {error && <div className="source-preview-actions">
          {error.issue === 'preview'
            ? <button type="button" className="staff-button" disabled={Boolean(busy)} onClick={() => load()}>Reload preview</button>
            : error.issue !== 'credits' && error.issue !== 'unavailable' &&
              <button type="button" className="staff-button" disabled={Boolean(busy || error.retryAt)}
                onClick={() => { setError(null); setPollAgain(value => value + 1); }}>Retry progress check</button>}
          <PendingButton className="staff-button" disabled={Boolean(busy)} pending={busy === 'discard'} pendingLabel="Discarding…"
            onClick={() => run('discard', { action: 'discard', id: draft.id })}>Discard import</PendingButton>
        </div>}
      </>}

      {showDraft && draft.status === 'choose' && <>
        <WebsiteDiscoveryResults key={draft.id} links={draft.links} cap={cap}
          selected={selected} savedUrls={state.savedUrls} busy={Boolean(busy)} onSelect={select} />
        <div className="source-preview-actions">
          <PendingButton className="desk-primary" pending={busy === 'start'} pendingLabel="Starting import…"
            disabled={Boolean(busy || error?.retryAt) || !selected.length || selected.length > cap}
            onClick={() => run('start', { action: 'start', mode: 'batch', urls: selected, institution, id: draft.id })}>Fetch selected pages</PendingButton>
          <PendingButton className="staff-button" disabled={Boolean(busy)} pending={busy === 'discard'} pendingLabel="Discarding…" onClick={() => run('discard', { action: 'discard', id: draft.id })}>Start over</PendingButton>
        </div>
      </>}

      {showDraft && draft.status === 'review' && <>
        <h3>{draft.refresh ? sameRefresh ? 'No content changes' : 'Review updated content' : 'Review pages'}</h3>
        {draft.interrupted && <p role="status">
          {draft.interrupted === 'expired' ? 'The import expired.' : 'The import stopped before it could finish.'}
          {draft.pages.length > 0 ? ' You can still save the pages below.' : ' Start a new preview to try again.'}
        </p>}
        {!draft.pages.length && !draft.interrupted && <p>No readable pages were found. Try a different public page.</p>}
        {draft.failed > 0 && <p role="status">
          {draft.pages.length > 0 && `${draft.pages.length} ${draft.pages.length === 1 ? 'page ready' : 'pages ready'} to review. `}
          {draft.failed} {draft.failed === 1 ? 'page couldn’t' : 'pages couldn’t'} be imported.
        </p>}
        {!!draft.failedUrls?.length && <details><summary>Pages that could not be imported</summary>
          <ul>{draft.failedUrls.map(url => <li key={url} className="website-import-url">{url}</li>)}</ul>
        </details>}
        <ul className="website-import-results">
          {draft.pages.map(page => {
            const duplicate = !draft.refresh && state.savedUrls.includes(page.url);
            return <li key={page.url}>
              {draft.refresh ? <strong>{page.title}</strong> : <label>
                <input type="checkbox" checked={selected.includes(page.url)} disabled={Boolean(busy) || duplicate || !selected.includes(page.url) && selected.length >= cap}
                  onChange={() => select(page.url)} /> {page.title}
              </label>}
              <a className="website-import-url" href={page.url} rel="noopener noreferrer">{page.url} <ExternalReferenceIcon /></a>
              {duplicate && <p className="website-import-muted">Already saved</p>}
              <details><summary>Preview extracted content</summary><div className="md-body"><ReferenceMarkdown sourcePreview>{page.markdown}</ReferenceMarkdown></div></details>
            </li>;
          })}
        </ul>
        <div className="source-preview-actions">
          <PendingButton className="desk-primary" pending={busy === 'save'} pendingLabel="Saving…"
            disabled={Boolean(busy) || (draft.refresh ? !draft.pages.length : !selected.length)} onClick={save}>
            {draft.refresh ? sameRefresh ? 'Confirm last checked date' : 'Replace saved page' : 'Save selected pages'}
          </PendingButton>
          <PendingButton className="staff-button" disabled={Boolean(busy)} pending={busy === 'discard'} pendingLabel="Discarding…"
            onClick={() => run('discard', { action: 'discard', id: draft.id })}>
            {draft.pages.length ? 'Discard preview' : 'Start new preview'}
          </PendingButton>
        </div>
      </>}
    </dialog>
  );
}
