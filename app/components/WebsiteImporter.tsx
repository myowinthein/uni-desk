'use client';

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { FieldError } from './FieldError';
import { fieldExamples } from './field-examples';
import { PendingButton } from './PendingButton';
import { RouteLoading } from './RouteLoading';
import { SourceDialogClose } from './SourceDialogClose';
import { SourcePreviewMarkdown } from './SourcePreviewMarkdown';
import { useFieldValidation } from './use-field-validation';
import { WebsiteOriginalPageLink } from './WebsiteSourcePreview';
import { formatDate } from '@/lib/format';
import { splitWebsiteUrls, unchangedWebsitePage, websiteBatchUrl, websiteHostKey, websiteImportUrl, WEBSITE_LIMIT, type WebsiteAllowance, type WebsiteImportIssue, type WebsiteLink, type WebsiteMode, type WebsitePage, type WebsiteReview } from '@/lib/website-source';
import { WORKSPACE_MAX_INSTITUTION_LENGTH } from '@/lib/workspace/institutions';

import { workspaceInvalidatedEvent, workspaceRequestHeaders } from '@/app/workspace/client-api';
import { WorkspaceFeedback } from '@/app/workspace/workspace-feedback';

type ImportState<Source> = {
  draft: WebsiteReview | null; allowance: WebsiteAllowance; savedUrls: string[]; slots: number | null; savedSources?: Source[];
  refreshableWebsiteIds?: Record<string, string>;
};
type ImportLoadAction = { kind: 'retry' } | { kind: 'check-status'; previousDraftId?: string };

class ImportRequestError extends Error {
  constructor(message: string, readonly issue?: WebsiteImportIssue, readonly retryAt?: number, readonly checkStart = false) { super(message); }
}

function importError(error: unknown, fallback: string) {
  return error instanceof ImportRequestError ? error : new ImportRequestError(fallback);
}

export type WebsiteRefreshTarget = { id: string; url: string };

type Props<Source> = {
  endpoint: string;
  assistToken?: string;
  workspaceKey?: string;
  workspaceId?: string;
  refresh?: WebsiteRefreshTarget;
  onClose: () => void;
  onSaved: (count: number, sources: Source[], action?: 'checked') => Promise<unknown>;
};

const options: { mode: WebsiteMode; label: string }[] = [
  { mode: 'scrape', label: 'Import one page' },
  { mode: 'batch', label: 'Import a list of pages' },
  { mode: 'map', label: 'Find pages on a website' },
  { mode: 'crawl', label: 'Import a website section' },
];
const exampleWebsite = 'https://uni.example';

type PageSelection = { checked: boolean; disabled: boolean; onChange: () => void };

function WebsitePageChoice({ children, selection }: { children: ReactNode; selection: PageSelection }) {
  return <label className="website-import-choice">
    <span className="website-import-choice-checkbox"><input type="checkbox" {...selection} /></span>
    <span className="website-import-choice-text">{children}</span>
  </label>;
}

function WebsitePageLink({ url, name, inline = false }: { url: string; name: string; inline?: boolean }) {
  return <a className={inline ? 'website-import-open-page website-import-open-page-inline' : 'website-import-open-page'}
    href={url} target="_blank" rel="noopener noreferrer"
    aria-label={`Open ${name}`} title="Open page">
    <ExternalReferenceIcon />
  </a>;
}

function websiteTitleCounts(titles: string[]) {
  const counts = new Map<string, number>();
  for (const title of titles) {
    const key = title.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function WebsiteDiscoveryResults({ links, cap, selected, savedUrls, fetchedUrls, busy, onSelect }: {
  links: WebsiteLink[];
  cap: number;
  selected: string[];
  savedUrls: string[];
  fetchedUrls: Set<string>;
  busy: boolean;
  onSelect: (url: string) => void;
}) {
  const pages = links.map(link => {
    const address = new URL(link.url);
    const title = link.title.replace(/\s+/g, ' ').trim();
    // Discovery uses the URL path as the fallback title.
    return { address, title: title === address.pathname || title === address.href ? '' : title };
  });
  const titleCounts = websiteTitleCounts(pages.map(({ title }) => title));
  const firstPage = pages[0];
  const hasAvailablePages = links.some(({ url }) => !fetchedUrls.has(url) && !savedUrls.includes(url));

  return <>
    <p className="website-import-discovery-instruction website-import-muted">
      {!firstPage ? 'No matching pages found. Try a different topic or URL.'
        : !hasAvailablePages ? 'All discovered pages have been fetched or saved.'
          : cap === 0 ? 'No credits left to fetch these pages.'
            : `Select up to ${cap} ${cap === 1 ? 'page' : 'pages'} from ${websiteHostKey(firstPage.address.hostname)}.`}
    </p>
    {firstPage && <ul className="website-import-checklist" role="list">
      {pages.map(({ address, title }) => {
        const { href, pathname } = address;
        const duplicateTitle = Boolean(title && (titleCounts.get(title.toLowerCase()) ?? 0) > 1);
        const label = title || (pathname === '/' ? 'Home page' : pathname);
        const status = savedUrls.includes(href) ? 'Already saved' : fetchedUrls.has(href) ? 'Already fetched' : null;
        const checked = selected.includes(href);
        return <li key={href}>
          <WebsitePageChoice selection={{ checked, disabled: busy || Boolean(status) || !checked && selected.length >= cap, onChange: () => onSelect(href) }}>
            <span className="website-import-choice-title">{label}</span>
            {duplicateTitle && <span className="website-import-choice-path website-import-muted" title={pathname}>{pathname}</span>}
            {status && <span className="website-import-choice-meta website-import-muted">{status}</span>}
          </WebsitePageChoice>
          <WebsitePageLink url={href} name={duplicateTitle ? `${label} (${pathname})` : label} />
        </li>;
      })}
    </ul>}
  </>;
}

function WebsiteReviewRow({ page, disambiguate, saved, selection }: {
  page: WebsitePage; disambiguate: boolean; saved: boolean; selection?: PageSelection;
}) {
  const id = useId();
  const checkboxId = `${id}-select`;
  const statusId = `${id}-status`;
  const [expanded, setExpanded] = useState(false);
  const title = page.title.trim();
  const lastWordStart = title.lastIndexOf(' ') + 1;
  const firstWords = title.slice(0, lastWordStart);
  const lastWord = title.slice(lastWordStart);
  const TitlePart = selection ? 'label' : 'strong';
  const titleProps = selection ? { htmlFor: checkboxId } : undefined;
  const address = new URL(page.url);
  const location = disambiguate ? `${address.hostname}${address.pathname}` : '';
  const name = location ? `${title} (${location})` : title;

  return <li>
    <div className={selection ? 'website-import-choice' : 'website-import-choice website-import-review-title-only'}>
      {selection && <span className="website-import-choice-checkbox">
        <input id={checkboxId} type="checkbox" aria-label={name}
          aria-describedby={saved ? statusId : undefined} {...selection} />
      </span>}
      <div className="website-import-choice-text">
        <div className="website-import-choice-title">
          {firstWords && <TitlePart {...titleProps}>{firstWords}</TitlePart>}
          <span className="website-title-end">
            <TitlePart {...titleProps}>{lastWord}</TitlePart>
            <WebsitePageLink url={page.url} name={name} inline />
          </span>
        </div>
        {location && <span className="website-import-choice-path website-import-muted" title={location}>{location}</span>}
        {saved && <span id={statusId} className="website-import-choice-meta website-import-muted">Saved</span>}
      </div>
    </div>
    <button type="button" className="website-import-preview-toggle" aria-label={`Preview ${name}`}
      aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
      Preview
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m4 2.75 3.25 3.25L4 9.25" />
      </svg>
    </button>
    <div id={id} className="website-import-review-content md-body" role="region" aria-label={`Extracted content from ${name}`} tabIndex={0} hidden={!expanded}>
      {expanded && <SourcePreviewMarkdown>{page.markdown}</SourcePreviewMarkdown>}
    </div>
  </li>;
}

function toggleSelection(current: string[], url: string) {
  return current.includes(url) ? current.filter(value => value !== url) : [...current, url];
}

function formatCredits(count: number, scope?: 'shared') {
  return `${count.toLocaleString('en-US')} ${scope ? `${scope} ` : ''}${count === 1 ? 'credit' : 'credits'}`;
}

function WebsiteReviewAddresses({ label, urls, inline }: {
  label: string; urls: string[]; inline?: boolean;
}) {
  if (!urls.length) return null;
  const list = <ul>{urls.map(url => <li key={url} className="website-import-url">{url}</li>)}</ul>;
  const className = 'website-import-failures website-import-muted';
  return inline ? <div className={className}>{list}</div> : <details className={className}>
    <summary>{label} ({urls.length})</summary>
    {list}
  </details>;
}

export function WebsiteImporter<Source extends { id: string }>({ endpoint, assistToken, workspaceKey, workspaceId, refresh: initialRefresh, onClose, onSaved }: Props<Source>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const refreshCancel = useRef<HTMLButtonElement>(null);
  const refreshDone = useRef<HTMLButtonElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const startedDraftId = useRef<string>();
  const editingUrls = useRef(false);
  const retryProgress = useRef<(() => void) | null>(null);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const titleId = useId();
  const [state, setState] = useState<ImportState<Source>>();
  const [selectedRefresh, setSelectedRefresh] = useState<WebsiteRefreshTarget>();
  const refresh = initialRefresh ?? selectedRefresh;
  const [checkedAt, setCheckedAt] = useState<string>();
  const [busy, setBusy] = useState<'load' | ImportLoadAction['kind'] | 'retry-progress' | 'start' | 'save' | 'discard' | null>('load');
  const [mode, setMode] = useState<WebsiteMode>('scrape');
  const [url, setUrl] = useState('');
  const [urls, setUrls] = useState('');
  const [topic, setTopic] = useState('');
  const [institution, setInstitution] = useState('');
  const [crawlLimit, setCrawlLimit] = useState('5');
  const [selected, setSelected] = useState<string[]>([]);
  const [reviewSelection, setReviewSelection] = useState<string[]>([]);
  const [discoveryDraftId, setDiscoveryDraftId] = useState<string | null>(null);
  const [error, setError] = useState<ImportRequestError | null>(null);
  const draft = state?.draft;
  const appliedReviewUrls = new Set(draft?.savedPageUrls);
  const reviewPages = draft?.pages.filter(page => draft.refresh || appliedReviewUrls.has(page.url) || !state?.savedUrls.includes(page.url)) ?? [];
  const selectedReviewUrls = reviewSelection.filter(url => !appliedReviewUrls.has(url) && reviewPages.some(page => page.url === url));
  const refreshId = refresh?.id;
  const limit = state?.slots === null ? WEBSITE_LIMIT.adminJob : WEBSITE_LIMIT.demoJob;
  const listedUrls = splitWebsiteUrls(urls);
  const sharedCredits = state?.allowance.site ?? 0;
  const workspaceCredits = state?.allowance.workspace;
  const available = Math.min(sharedCredits, workspaceCredits ?? Infinity);
  const requestLimit = Math.min(limit, available);
  const startUrl = mode === 'batch' ? null : websiteImportUrl(url);
  const savedPage = !refresh && mode === 'scrape' && startUrl && state?.savedUrls.includes(startUrl.href) ? startUrl.href : undefined;
  const savedPageId = savedPage && state?.refreshableWebsiteIds?.[savedPage];
  const parsedBatchUrls = mode === 'batch' ? listedUrls.map(websiteBatchUrl) : [];
  const invalidUrl = parsedBatchUrls.indexOf(null);
  const uniqueBatchUrls = [...new Set(parsedBatchUrls.flatMap(url => url ? [url.href] : []))];
  const newBatchUrls = uniqueBatchUrls.filter(url => !state?.savedUrls.includes(url));
  const skippedBatchUrls = uniqueBatchUrls.filter(url => state?.savedUrls.includes(url));
  const savedBatchCount = skippedBatchUrls.length;
  const batchSize = newBatchUrls.length;
  const allBatchUrlsSaved = savedBatchCount > 0 && batchSize === 0 && invalidUrl < 0;
  const pages = Number(crawlLimit);
  const validation = useFieldValidation({
    url: !url.trim() ? 'Enter a website URL.'
      : !startUrl ? 'Enter a public HTTPS page URL without query parameters.'
        : mode === 'crawl' && startUrl.pathname === '/' ? 'Enter a section URL such as /admissions/.' : undefined,
    urls: !listedUrls.length ? 'Enter at least one page URL.'
      : listedUrls.length > limit ? `Enter ${limit} URLs or fewer for this import.`
        : invalidUrl >= 0 ? `URL ${invalidUrl + 1} must be a public HTTPS page without query parameters.`
          : requestLimit > 0 && batchSize > requestLimit ? `Enter up to ${requestLimit} different ${requestLimit === 1 ? 'URL' : 'URLs'} for this import.` : undefined,
    topic: topic.trim().length > 100 ? 'Use 100 characters or fewer.' : undefined,
    crawlLimit: requestLimit > 0 && (!Number.isInteger(pages) || pages < 1 || pages > requestLimit)
      ? `Enter a whole number from 1 to ${requestLimit}.` : undefined,
    institution: institution.trim().length > WORKSPACE_MAX_INSTITUTION_LENGTH || /[\x00-\x1f]/.test(institution.trim())
      ? `Use up to ${WORKSPACE_MAX_INSTITUTION_LENGTH} characters on one line.` : undefined,
  });

  const send = useCallback(async (body?: Record<string, unknown>, signal?: AbortSignal): Promise<ImportState<Source>> => {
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
        ? 'Couldn’t confirm the import started.'
        : 'Couldn’t reach Uni Desk. Try again shortly.';
      throw new ImportRequestError(message, 'temporary', undefined, body?.action === 'start');
    }
    const data = await response.json().catch(() => null);
    if (response.status === 401 && workspaceKey) window.dispatchEvent(new CustomEvent(workspaceInvalidatedEvent, { detail: workspaceKey }));
    if (!response.ok || !data) {
      const retryAt = Number.isSafeInteger(data?.retryAfter) && data.retryAfter > 0 ? Date.now() + data.retryAfter * 1000 : undefined;
      if (data?.storageIssue) {
        const checkStart = body?.action === 'start';
        const issue = ['temporary', 'busy'].includes(data.storageIssue) ? 'temporary' : 'unavailable';
        const message = checkStart ? 'Couldn’t verify the import.'
          : body?.action === 'save' ? 'Couldn’t confirm the save. Your preview is still here.'
            : 'Couldn’t load import progress.';
        throw new ImportRequestError(message, issue, undefined, checkStart);
      }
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

  const showCheckedDate = useCallback(async (result: ImportState<Source>) => {
    if (!refreshId || result.draft?.refresh?.id !== refreshId || !result.draft?.checkedAt) return;
    await onSavedRef.current(1, result.savedSources ?? [], 'checked').catch(() => {});
    setCheckedAt(result.draft.checkedAt);
  }, [refreshId]);

  const load = useCallback((action?: ImportLoadAction) => {
    const controller = new AbortController();
    const checkStart = action?.kind === 'check-status';
    setBusy(action?.kind ?? 'load');
    if (!action) setError(null);
    void send(undefined, controller.signal).then(async result => {
      if (controller.signal.aborted) return;
      const unchanged = result.draft?.refresh?.id === refreshId ? unchangedWebsitePage(result.draft) : null;
      if (unchanged && result.draft) {
        if (checkStart) {
          setError(null);
          setBusy('load');
        }
        setState(result);
        const completed = await send({ action: 'save', id: result.draft.id, urls: [unchanged.url] }, controller.signal);
        if (controller.signal.aborted) return;
        await showCheckedDate(completed);
        setState(completed);
        setError(null);
        return;
      }
      if (checkStart && result.draft?.id !== action.previousDraftId) {
        startedDraftId.current = result.draft?.id;
        await showCheckedDate(result);
      }
      setState(result);
      if (checkStart && (!result.draft || result.draft.id === action.previousDraftId)) {
        setError(new ImportRequestError('There’s no new import to review. You can try again.'));
      } else {
        setError(null);
      }
    }).catch(error => {
      if (controller.signal.aborted) return;
      const feedback = importError(error, 'Could not check the website import. Try again.');
      setError(checkStart ? new ImportRequestError(feedback.message, feedback.issue, feedback.retryAt, true) : feedback);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(null);
    });
    return controller;
  }, [refreshId, send, showCheckedDate]);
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
        if (!controller.signal.aborted) setBusy(current => current === 'retry-progress' ? null : current);
        schedule();
      }
    }
    retryProgress.current = () => {
      setBusy('retry-progress');
      failures = 0;
      if (polling) return;
      clearTimeout(timer);
      timer = undefined;
      nextPollAt = Date.now();
      schedule();
    };
    const onVisible = () => {
      if (!document.hidden) schedule();
      else { clearTimeout(timer); timer = undefined; }
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      retryProgress.current = null;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [jobId, send]);

  async function run(kind: 'start' | 'discard', body: Record<string, unknown>) {
    if (busy || kind === 'start' && (error?.retryAt || error?.checkStart)) return;
    setBusy(kind);
    setError(null);
    try {
      const result = await send(body);
      if (kind === 'start') {
        if (!body.id) startedDraftId.current = result.draft?.id;
        await showCheckedDate(result);
      }
      setState(result);
      setSelected([]);
      if (kind === 'discard' || !body.id) setReviewSelection([]);
    } catch (error) {
      editingUrls.current = false;
      const feedback = importError(error, 'The import could not be updated.');
      setError(feedback);
      if (feedback.issue === 'preview' || feedback.issue === 'already-saved') {
        const result = await send().catch(() => null);
        if (result) {
          setState(result);
          if (feedback.issue === 'already-saved') setError(null);
        }
      }
    } finally {
      setBusy(null);
    }
  }

  function editUrls(draft: WebsiteReview) {
    if (busy) return;
    const input = draft.retryInput;
    if (startedDraftId.current !== draft.id) {
      if (input) setInstitution(input.institution);
      if (input?.mode === 'crawl') {
        setMode('crawl');
        setUrl(input.url);
        setCrawlLimit(String(input.limit));
      } else {
        const previousUrls = input?.urls ?? draft.failedUrls;
        if (previousUrls?.length) {
          setMode('batch');
          setUrls(previousUrls.join('\n'));
        }
      }
    }
    validation.reset();
    editingUrls.current = true;
    void run('discard', { action: 'discard', id: draft.id });
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || error?.retryAt || !canStart || !validation.validateForm(event.currentTarget)) return;
    if (refresh) {
      void run('start', { action: 'start', sourceId: refresh.id });
    } else {
      void run('start', { action: 'start', mode, institution, url, urls: newBatchUrls, topic, limit: crawlLimit,
        ...(skippedBatchUrls.length ? { skippedUrls: skippedBatchUrls } : {}) });
    }
  }

  async function save() {
    if (!draft || busy) return;
    const chosen = draft.refresh ? draft.pages.map(page => page.url) : selectedReviewUrls;
    if (!chosen.length) return;
    setBusy('save');
    setError(null);
    const savedSources = new Map<string, Source>();
    let checkpoint: ImportState<Source> | undefined;
    let applied = 0;
    let complete = false;
    try {
      // Keep the preview steady while saving. Retain the last confirmed state
      // so an interrupted batch can show which pages still need to be saved.
      for (const [index, url] of chosen.entries()) {
        const finish = index === chosen.length - 1;
        checkpoint = await send({ action: 'save', id: draft.id, urls: [url], finish });
        for (const source of checkpoint.savedSources ?? []) savedSources.set(source.id, source);
        applied++;
      }
      complete = true;
    } catch (error) {
      // The save may have completed before the response was lost.
      const result = await send().catch(() => checkpoint);
      const recoveredDraft = result?.draft?.id === draft.id ? result.draft : undefined;
      if (result && (!draft.refresh || recoveredDraft?.status === 'saved') && chosen.every(url => result.savedUrls.includes(url))) {
        complete = true;
        applied = chosen.length;
      } else {
        const recoveredUrls = new Set(recoveredDraft?.savedPageUrls);
        applied = Math.max(applied, chosen.filter(url => recoveredUrls.has(url)).length);
        setError(importError(error, 'Some pages could not be saved.'));
        if (result) {
          setState(result);
          if (!draft.refresh) setReviewSelection(items => items.filter(item => !result.savedUrls.includes(item)));
        }
      }
    } finally {
      if (applied) await onSaved(applied, [...savedSources.values()]).catch(() => {});
      if (complete) dialog.current?.close();
      else setBusy(null);
    }
  }

  const reviewingRefresh = draft?.refresh?.id === refreshId && Boolean(draft?.refresh);
  const pendingCheckSave = reviewingRefresh && Boolean(unchangedWebsitePage(draft));
  const showDraft = draft && draft.status !== 'saved' && !pendingCheckSave && (draft.status === 'running' || !refresh && !draft.refresh || reviewingRefresh);
  const reviewing = showDraft && draft.status === 'review';
  const urlFieldId = validation.fieldId(mode === 'batch' ? 'urls' : 'url');
  const compactRefresh = Boolean(refresh && !showDraft);
  const confirmingRefresh = compactRefresh && Boolean(state) && !checkedAt && !pendingCheckSave;
  const showingRefreshReview = Boolean(reviewing && reviewingRefresh);
  useEffect(() => {
    if (checkedAt) refreshDone.current?.focus();
    else if (confirmingRefresh) refreshCancel.current?.focus();
    else if (showingRefreshReview) reviewHeading.current?.focus();
  }, [checkedAt, confirmingRefresh, showingRefreshReview]);
  useEffect(() => {
    if (!editingUrls.current || busy || showDraft) return;
    editingUrls.current = false;
    document.getElementById(urlFieldId)?.focus();
  }, [busy, showDraft, urlFieldId]);
  const hasDiscoveredPages = reviewing && draft.links.length > 0;
  const noPagesImported = Boolean(reviewing && reviewPages.length === 0);
  const failedUrls = reviewing ? draft.failedUrls ?? [] : [];
  const showFailedUrls = noPagesImported && Math.max(draft?.failed ?? 0, failedUrls.length) <= 2;
  const skippedUrls = reviewing && !draft.refresh ? [...new Set([
    ...(draft.skippedUrls ?? []),
    ...draft.pages.filter(page => !appliedReviewUrls.has(page.url) && state.savedUrls.includes(page.url)).flatMap(page => {
      const addresses = [page.url, ...(page.aliases ?? [])];
      const requested = addresses.filter(url => draft.fetchedUrls?.includes(url));
      return requested.length ? requested : addresses.slice(0, 1);
    }),
  ])] : [];
  const onlySkippedPages = noPagesImported && skippedUrls.length > 0 && !draft?.failed && !failedUrls.length && !draft?.interrupted;
  const showDiscovery = showDraft && (draft.status === 'choose' || hasDiscoveredPages && discoveryDraftId === draft.id);
  const fetchedUrls = new Set([...(draft?.fetchedUrls ?? []), ...(draft?.pages.map(page => page.url) ?? [])]);
  const fetchSelection = showDiscovery ? selected.filter(url => draft.links.some(link => link.url === url)
    && !fetchedUrls.has(url) && !state.savedUrls.includes(url)) : [];
  const startingSelectedPages = busy === 'start' && showDiscovery;
  const runningFetch = showDraft && draft.status === 'running' ? draft : null;
  const fetchingPageCount = startingSelectedPages ? fetchSelection.length : runningFetch?.total;
  const fetchingLabel = fetchingPageCount === 1 ? 'Fetching page' : 'Fetching pages';
  const fetchingStatus = fetchingPageCount && fetchingPageCount > 1 && runningFetch?.completed !== undefined
    ? `${fetchingLabel} (${runningFetch.completed} of ${fetchingPageCount})` : `${fetchingLabel}…`;
  const reviewCap = state?.slots ?? limit;
  const reviewTitles = websiteTitleCounts(reviewPages.map(({ title }) => title));
  const validSelection = fetchSelection.length > 0 && fetchSelection.length <= requestLimit;
  const estimate = mode === 'batch' ? batchSize : mode === 'crawl' ? pages : 1;
  const showEstimate = !savedPage && Number.isInteger(estimate) && estimate > 0 && estimate <= limit && parsedBatchUrls.length <= limit && invalidUrl < 0;
  const refreshUrlId = `${titleId}-refresh-url`;
  const refreshResultId = `${titleId}-refresh-result`;
  const refreshUrlTail = refresh?.url.match(/[^/.-]{1,12}\/?$|.$/)?.[0] ?? '';
  const hasAllowance = available > 0;
  const exceedsAllowance = hasAllowance && estimate > available;
  const sourceSlotsFull = !refresh && state?.slots === 0;
  const canStart = hasAllowance && !sourceSlotsFull && !savedPage && !allBatchUrlsSaved && !error?.checkStart;
  const closeLocked = busy === 'start' || busy === 'save' || busy === 'discard';
  const retrySeconds = error?.retryAt ? Math.max(1, Math.ceil((error.retryAt - Date.now()) / 1000)) : null;
  const retryLoad = !state || pendingCheckSave;
  const retryMessage = error?.issue === 'busy' ? (retrySeconds
    ? ` Try again in ${retrySeconds} ${retrySeconds === 1 ? 'second' : 'seconds'}.` : ' Try again.') : '';
  const errorMessage = error ? `${error.message}${retryMessage}` : '';
  const importFeedback = error && <div className="website-import-feedback">
    {state && error.checkStart && draft?.status !== 'running'
      ? <WorkspaceFeedback message={errorMessage}>
        <PendingButton className="workspace-button" pending={busy === 'check-status'} pendingLabel="Checking status…"
          disabled={Boolean(busy)} onClick={() => load({ kind: 'check-status', previousDraftId: draft?.id })}>Check import status</PendingButton>
      </WorkspaceFeedback>
      : <p className="workspace-error" role="alert">{errorMessage}</p>}
    {retryLoad && <PendingButton className="workspace-button" pending={busy === 'retry'} pendingLabel="Retrying…"
      disabled={Boolean(busy)} onClick={() => load({ kind: 'retry' })}>Retry</PendingButton>}
  </div>;
  const errorAtActions = confirmingRefresh || (state && !showDraft && !refresh) || runningFetch || showDiscovery || reviewing;

  return (
    <dialog ref={dialog} className={compactRefresh ? 'workspace-dialog workspace-confirm-dialog' : 'website-import-dialog'}
      onClose={onClose} aria-labelledby={titleId} aria-describedby={checkedAt ? refreshResultId : confirmingRefresh ? refreshUrlId : undefined}
      onCancel={event => { if (closeLocked) event.preventDefault(); }}>
      <header className={`source-preview-heading${compactRefresh ? ' website-refresh-heading' : ''}${confirmingRefresh || checkedAt ? '' : ' source-dialog-heading'}`}>
        <h2 id={titleId}>{confirmingRefresh ? 'Check for updates?' : refresh ? 'Check for updates' : 'Import website'}</h2>
        {state && <span className="website-import-credits website-import-muted" role="status">
          {workspaceCredits === undefined ? formatCredits(sharedCredits, 'shared') : formatCredits(workspaceCredits)} left
        </span>}
        {!confirmingRefresh && !checkedAt && <SourceDialogClose autoFocus disabled={closeLocked} onClick={() => dialog.current?.close()} />}
      </header>
      {busy === 'load' && !confirmingRefresh && !checkedAt &&
        <RouteLoading>{pendingCheckSave ? 'Saving fetch date…' : refresh ? 'Loading update status…' : 'Loading import…'}</RouteLoading>}
      {!errorAtActions && importFeedback}

      {refresh && confirmingRefresh && <>
        <p id={refreshUrlId} className="website-import-url website-refresh-url">
          {refresh.url.slice(0, refresh.url.length - refreshUrlTail.length)}<span className="website-title-end">
            <span>{refreshUrlTail}</span>
            <WebsiteOriginalPageLink url={refresh.url} />
          </span>
        </p>
        <form className="workspace-confirm-form" onSubmit={start} noValidate>
          {state && !hasAllowance && <p className="workspace-error" role="status">No credits left to check this page.</p>}
          {importFeedback}
          <div className="workspace-actions">
            <button ref={refreshCancel} type="button" className="workspace-button" disabled={closeLocked} onClick={() => dialog.current?.close()}>Cancel</button>
            <PendingButton type="submit" className="desk-primary" pending={busy === 'load' || busy === 'start'}
              pendingLabel={busy === 'load' ? 'Loading…' : 'Checking…'} disabled={!state || closeLocked || Boolean(error?.retryAt || error?.checkStart) || !hasAllowance}>
              Check now ({formatCredits(1)})
            </PendingButton>
          </div>
        </form>
      </>}

      {checkedAt && <>
        <p id={refreshResultId} role="status">No changes found. Last fetched <time dateTime={checkedAt}>
          {formatDate(checkedAt, { year: 'numeric', month: 'short', day: 'numeric' })}
        </time>.</p>
        <div className="workspace-confirm-form">
          <div className="workspace-actions">
            <button ref={refreshDone} type="button" className="desk-primary" onClick={() => dialog.current?.close()}>Done</button>
          </div>
        </div>
      </>}

      {state && !showDraft && !refresh &&
        <form onSubmit={start} className="website-import-fields" noValidate>
          <label>Import method
            <span className="website-import-select">
              <select value={mode} onChange={event => { setMode(event.target.value as WebsiteMode); validation.reset(); }} disabled={Boolean(busy)}>
                {options.map(option => <option key={option.mode} value={option.mode}>{option.label}</option>)}
              </select>
            </span>
          </label>
          {mode === 'batch' ? <div className="form-field">
            <label>Page URLs
              <textarea required rows={4} value={urls} disabled={Boolean(busy)}
                placeholder={`${exampleWebsite}/admissions/\n${exampleWebsite}/scholarships/`}
                {...validation.fieldProps('urls', setUrls)} />
            </label>
            <FieldError {...validation.fieldError('urls')} />
            {savedBatchCount > 0 && invalidUrl < 0 && <p className="website-import-muted" role="status">
              {allBatchUrlsSaved ? savedBatchCount === 1 ? 'This page is already saved.' : 'All these pages are already saved.'
                : savedBatchCount === 1 ? '1 saved page will be skipped.' : `${savedBatchCount} saved pages will be skipped.`}
            </p>}
          </div> : <div className="form-field">
            <label>{mode === 'crawl' ? 'Website section URL' : 'Website URL'}
              <input required type="url" value={url} disabled={Boolean(busy)}
                placeholder={mode === 'map' ? exampleWebsite : `${exampleWebsite}/admissions/`}
                {...validation.fieldProps('url', setUrl)} />
            </label>
            <FieldError {...validation.fieldError('url')} />
            {savedPage && <p className="website-import-muted" role="status">This page is already saved.</p>}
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
                placeholder={String(Math.max(1, Math.min(5, requestLimit)))}
                {...validation.fieldProps('crawlLimit', setCrawlLimit)} />
            </label>
            <FieldError {...validation.fieldError('crawlLimit')} />
          </div>}
          <div className="form-field">
            <label>Institution name (optional)
              <input value={institution} disabled={Boolean(busy)} placeholder={fieldExamples.institution}
                {...validation.fieldProps('institution', setInstitution)} />
            </label>
            <FieldError {...validation.fieldError('institution')} />
          </div>
          {sourceSlotsFull && <p className="website-import-muted">All five custom source slots are in use.</p>}
          {!hasAllowance && <p className="website-import-muted">There is no remaining allowance for this action.</p>}
          {exceedsAllowance && <p className="website-import-muted">This request exceeds the remaining allowance.</p>}
          {importFeedback}
          {savedPage && savedPageId ? <button type="button" className="desk-primary" disabled={Boolean(busy)} onClick={() => {
            setState(undefined);
            setBusy('load');
            setSelectedRefresh({ id: savedPageId, url: savedPage });
          }}>Check for updates</button> : <PendingButton type="submit" className="desk-primary" pending={busy === 'start'}
            pendingLabel={mode === 'scrape' ? 'Loading preview…' : mode === 'map' ? 'Finding pages…' : 'Starting import…'}
            disabled={Boolean(busy || error?.retryAt) || !canStart}>
            {mode === 'map' ? 'Find pages' : mode === 'scrape' ? 'Preview page' : 'Start import'}
            {showEstimate && ` (${formatCredits(estimate)})`}
          </PendingButton>}
        </form>}

      {(startingSelectedPages || runningFetch) && !error && <div className="website-import-fetching">
        <RouteLoading>{fetchingStatus}</RouteLoading>
      </div>}
      {runningFetch && error && <>{importFeedback}<div className="source-preview-actions">
        {error.issue === 'preview'
          ? <PendingButton className="workspace-button" pending={busy === 'retry'} pendingLabel="Retrying…"
            disabled={Boolean(busy)} onClick={() => load({ kind: 'retry' })}>Retry</PendingButton>
          : error.issue !== 'credits' && error.issue !== 'unavailable' &&
            <PendingButton className="workspace-button" pending={busy === 'retry-progress'} pendingLabel="Retrying…"
              disabled={Boolean(busy || error.retryAt)} onClick={() => retryProgress.current?.()}>Retry</PendingButton>}
        <PendingButton className="workspace-button" disabled={Boolean(busy)} pending={busy === 'discard'} pendingLabel="Discarding…"
          onClick={() => run('discard', { action: 'discard', id: runningFetch.id })}>Discard import</PendingButton>
      </div></>}

      {reviewing && !startingSelectedPages && (hasDiscoveredPages && (showDiscovery || !noPagesImported) || showingRefreshReview) && <div className="website-import-step-heading">
        {(showDiscovery || showingRefreshReview) && <h3 ref={showingRefreshReview ? reviewHeading : undefined}
          tabIndex={showingRefreshReview ? -1 : undefined}>{showDiscovery ? 'Choose pages to fetch'
          : 'Review updated content'}</h3>}
        {hasDiscoveredPages && <button type="button" className="website-import-step-button" disabled={Boolean(busy)}
          onClick={() => setDiscoveryDraftId(showDiscovery ? null : draft.id)}>
          {showDiscovery ? <>{noPagesImported ? 'Review results' : 'Review fetched pages'} <span aria-hidden="true">→</span></>
            : <><span aria-hidden="true">←</span> Back to discovered pages</>}
        </button>}
      </div>}

      {showDiscovery && !startingSelectedPages && <>
        <WebsiteDiscoveryResults links={draft.links} cap={requestLimit} selected={fetchSelection} savedUrls={state.savedUrls}
          fetchedUrls={fetchedUrls} busy={Boolean(busy)}
          onSelect={url => setSelected(current => toggleSelection(current, url))} />
        {importFeedback}
        <div className="source-preview-actions">
          <button type="button" className="desk-primary" disabled={Boolean(busy || error?.retryAt || error?.checkStart) || !validSelection}
            onClick={() => run('start', { action: 'start', mode: 'batch', urls: fetchSelection, id: draft.id })}>
            Fetch selected pages{fetchSelection.length > 0 && ` (${formatCredits(fetchSelection.length)})`}
          </button>
          <PendingButton className="staff-button" disabled={Boolean(busy)} pending={busy === 'discard'} pendingLabel="Discarding…" onClick={() => run('discard', { action: 'discard', id: draft.id })}>Start over</PendingButton>
        </div>
      </>}

      {reviewing && !showDiscovery && <>
        {noPagesImported && <p role="status">{onlySkippedPages
          ? skippedUrls.length === 1 ? 'This page is already saved.' : 'These pages are already saved.'
          : draft.interrupted === 'expired' ? 'The import expired before any pages were ready.' : 'No pages could be imported.'}</p>}
        {!noPagesImported && draft.interrupted && <p role="status">
          {draft.interrupted === 'expired' ? 'The import expired.' : 'The import stopped early.'} You can still save the pages below.
        </p>}
        {reviewPages.length > 0 && <ul className="website-import-checklist website-import-review-list" role="list">
          {reviewPages.map(page => {
            const saved = appliedReviewUrls.has(page.url);
            const checked = selectedReviewUrls.includes(page.url);
            return <WebsiteReviewRow key={`${draft.id}:${page.url}`} page={page} saved={saved}
              disambiguate={(reviewTitles.get(page.title.toLowerCase()) ?? 0) > 1}
              selection={draft.refresh ? undefined : {
                checked,
                disabled: Boolean(busy) || saved || !checked && selectedReviewUrls.length >= reviewCap,
                onChange: () => setReviewSelection(current => toggleSelection(current, page.url)),
              }} />;
          })}
        </ul>}
        {!noPagesImported && !draft.interrupted && draft.failed > 0 && !failedUrls.length && <p role="status">
          {draft.failed} {draft.failed === 1 ? 'page couldn’t' : 'pages couldn’t'} be imported.
        </p>}
        <WebsiteReviewAddresses key={`${draft.id}:failed`} label="Failed pages" urls={failedUrls} inline={showFailedUrls} />
        <WebsiteReviewAddresses key={`${draft.id}:skipped`} label="Skipped pages" urls={skippedUrls}
          inline={onlySkippedPages && skippedUrls.length <= 2} />
        {importFeedback}
        <div className="source-preview-actions">
          {noPagesImported ? hasDiscoveredPages
            ? <button type="button" className="desk-primary" disabled={Boolean(busy)}
              onClick={() => setDiscoveryDraftId(draft.id)}>Back to discovered pages</button>
            : <PendingButton className="desk-primary" disabled={Boolean(busy)} pending={busy === 'discard'}
              pendingLabel="Opening form…" onClick={() => editUrls(draft)}>Edit URLs</PendingButton>
            : <>
              <PendingButton className="desk-primary" pending={busy === 'save'} pendingLabel="Saving…"
                disabled={Boolean(busy) || !draft.refresh && !selectedReviewUrls.length} onClick={save}>
                {draft.refresh ? 'Replace saved page' : 'Save selected pages'}
              </PendingButton>
              <PendingButton className="staff-button" disabled={Boolean(busy)} pending={busy === 'discard'} pendingLabel="Discarding…"
                onClick={() => run('discard', { action: 'discard', id: draft.id })}>
                Start over
              </PendingButton>
            </>}
        </div>
      </>}
    </dialog>
  );
}
