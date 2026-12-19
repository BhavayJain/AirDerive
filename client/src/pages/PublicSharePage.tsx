import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowDownToLine,
  Clock,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { FileIcon } from '../components/FileIcon';
import { Button, Field, Input, Skeleton, Spinner } from '../components/ui';
import { api, ApiError, errorMessage } from '../lib/api';
import { formatBytes, formatDate, formatUntil, fileTypeLabel } from '../lib/format';
import type { PublicShare } from '../lib/types';

type LockedState = { kind: 'loading' } | { kind: 'error'; message: string; expired?: boolean } | { kind: 'ready'; share: PublicShare };

function withAccess(url: string | null, accessToken: string | null | undefined): string | null {
  if (!url) return null;
  if (!accessToken || url.includes('access=')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}access=${encodeURIComponent(accessToken)}`;
}

function TextPreview({ url }: { url: string }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setText(null);
    setFailed(false);
    fetch(url, { credentials: 'omit', cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('failed');
        const body = await res.text();
        if (!cancelled) setText(body.slice(0, 200_000));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (failed) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-ink-soft">
        <AlertCircle className="h-5 w-5 text-muted" aria-hidden />
        <p className="text-[13px]">This document could not be loaded for preview.</p>
      </div>
    );
  }
  if (text === null) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="h-5 w-5" />
      </div>
    );
  }
  return (
    <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words px-6 py-5 font-mono text-[12.5px] leading-relaxed text-ink-soft">
      {text || 'This document is empty.'}
    </pre>
  );
}

function PreviewBody({ share, url }: { share: PublicShare; url: string | null }) {
  const kind = share.file.previewKind;
  if (kind === 'none' || !url) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-canvas text-muted">
          <FileIcon kind={share.file.kind} extension={share.file.extension} className="h-7 w-7" />
        </span>
        <div>
          <p className="text-[14px] font-medium text-ink">Preview is not available for this file type</p>
          <p className="mt-1 text-[12.5px] text-ink-soft">
            {share.allowDownload
              ? 'Download the file to open it with a compatible application.'
              : 'The owner has disabled downloads for this link.'}
          </p>
        </div>
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <div className="flex max-h-[64vh] items-center justify-center overflow-hidden bg-[#f4f2ed] p-4 sm:p-6">
        <img
          src={url}
          alt={share.file.name}
          className="max-h-[58vh] max-w-full rounded-lg object-contain shadow-card"
        />
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div className="flex items-center justify-center bg-black/90">
        {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
        <video src={url} controls className="max-h-[64vh] w-full" preload="metadata">
          Your browser cannot play this video.
        </video>
      </div>
    );
  }

  if (kind === 'audio') {
    return (
      <div className="flex flex-col items-center justify-center gap-4 bg-canvas px-6 py-14">
        <FileIcon kind={share.file.kind} extension={share.file.extension} className="h-9 w-9" />
        <audio src={url} controls className="w-full max-w-md" preload="metadata">
          Your browser cannot play this audio file.
        </audio>
      </div>
    );
  }

  if (kind === 'pdf') {
    return (
      <iframe
        src={url}
        title={share.file.name}
        className="h-[64vh] w-full border-0 bg-canvas"
      />
    );
  }

  if (kind === 'text') {
    return <TextPreview url={url} />;
  }

  return null;
}

export function PublicSharePage() {
  const { token = '' } = useParams();
  const [state, setState] = useState<LockedState>({ kind: 'loading' });
  const [password, setPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);

  const load = useCallback(
    async (access?: string | null) => {
      if (!token) {
        setState({ kind: 'error', message: 'This sharing link is not valid.' });
        return;
      }
      setState({ kind: 'loading' });
      try {
        const query = access ? `?access=${encodeURIComponent(access)}` : '';
        const share = await api.publicShare(`${token}${query}`);
        if (share.accessToken) setAccessToken(share.accessToken);
        setState({
          kind: 'ready',
          share:
            share.expiresAt && new Date(share.expiresAt).getTime() < Date.now() && !share.unlocked
              ? share
              : share
        });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'not_found') {
          setState({
            kind: 'error',
            message: 'This link does not exist, was revoked by the owner, or the file was removed.'
          });
        } else if (err instanceof ApiError && err.code === 'expired') {
          setState({ kind: 'error', message: 'This sharing link has expired.', expired: true });
        } else {
          setState({ kind: 'error', message: errorMessage(err, 'We could not open this sharing link.') });
        }
      }
    },
    [token]
  );

  useEffect(() => {
    void load(accessToken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (!password || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const share = await api.unlockPublicShare(token, password);
      setAccessToken(share.accessToken ?? null);
      setPassword('');
      setState({ kind: 'ready', share });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_password') {
        setUnlockError('That password is not correct. Please try again.');
      } else if (err instanceof ApiError && err.code === 'expired') {
        setState({ kind: 'error', message: 'This sharing link has expired.', expired: true });
      } else {
        setUnlockError(errorMessage(err, 'We could not unlock this link. Please try again.'));
      }
    } finally {
      setUnlocking(false);
    }
  }

  const share = state.kind === 'ready' ? state.share : null;
  const previewUrl = useMemo(() => withAccess(share?.previewUrl ?? null, accessToken), [share, accessToken]);
  const downloadUrl = useMemo(() => withAccess(share?.downloadUrl ?? null, accessToken), [share, accessToken]);
  const needPassword = Boolean(share && share.requiresPassword && !share.unlocked);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="flex items-center justify-between px-5 py-4 sm:px-8">
        <Link to="/" aria-label="AirDrive home">
          <Logo small />
        </Link>
        <span className="hidden items-center gap-1.5 text-[12px] font-medium text-muted sm:flex">
          <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden />
          Secure file sharing
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 pb-12 pt-2 sm:px-6">
        {state.kind === 'loading' ? (
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-card">
            <div className="flex items-center gap-3">
              <Skeleton className="h-11 w-11 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
            <Skeleton className="mt-5 h-64 w-full" />
          </div>
        ) : state.kind === 'error' ? (
          <div className="mx-auto max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-card">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-danger-soft text-danger">
              {state.expired ? <Clock className="h-5 w-5" aria-hidden /> : <AlertCircle className="h-5 w-5" aria-hidden />}
            </span>
            <h1 className="mt-4 text-[17px] font-semibold tracking-tight text-ink">
              {state.expired ? 'This link has expired' : 'This link is unavailable'}
            </h1>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-soft">{state.message}</p>
            <p className="mt-4 text-[12.5px] text-muted">
              Ask the owner for a new link, or{' '}
              <Link to="/" className="font-medium text-accent hover:underline">
                return to AirDrive
              </Link>
              .
            </p>
          </div>
        ) : needPassword ? (
          <form
            onSubmit={submitPassword}
            className="mx-auto w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-card"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <Lock className="h-5 w-5" aria-hidden />
            </span>
            <h1 className="mt-4 text-[17px] font-semibold tracking-tight text-ink">This file is password protected</h1>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
              Enter the password shared with you to view{' '}
              <span className="font-medium text-ink">{share?.file.name}</span>.
            </p>
            <div className="mt-5 space-y-3">
              <Field label="Link password" htmlFor="share-password" error={unlockError ?? undefined}>
                {(id) => (
                  <Input
                    id={id}
                    type="password"
                    autoComplete="off"
                    autoFocus
                    value={password}
                    invalid={Boolean(unlockError)}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter password"
                  />
                )}
              </Field>
              <Button type="submit" className="w-full" loading={unlocking} disabled={!password}>
                Unlock file
              </Button>
            </div>
          </form>
        ) : share ? (
          <div className="animate-fade-in overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
            <div className="flex flex-col gap-4 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex min-w-0 items-center gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas">
                  <FileIcon kind={share.file.kind} extension={share.file.extension} className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <h1 className="truncate text-[15px] font-semibold tracking-tight text-ink" title={share.file.name}>
                    {share.file.name}
                  </h1>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted">
                    <span>{fileTypeLabel(share.file.extension)}</span>
                    <span aria-hidden>·</span>
                    <span>{formatBytes(share.file.sizeBytes)}</span>
                    {share.file.updatedAt ? (
                      <>
                        <span aria-hidden>·</span>
                        <span>Updated {formatDate(share.file.updatedAt)}</span>
                      </>
                    ) : null}
                  </p>
                </div>
              </div>
              {downloadUrl && share.allowDownload ? (
                <a
                  href={downloadUrl}
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-ink px-3.5 text-[13px] font-medium text-white transition-colors hover:bg-ink/90"
                >
                  <ArrowDownToLine className="h-4 w-4" aria-hidden />
                  Download
                </a>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[12px] text-muted">
                  <FileText className="h-3.5 w-3.5" aria-hidden />
                  View only
                </span>
              )}
            </div>

            <div className="border-b border-line">
              <PreviewBody share={share} url={previewUrl} />
            </div>

            <div className="flex flex-col gap-2 px-5 py-4 text-[12px] text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {share.expiresAt ? (
                  <>
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    <span>Link expires {formatUntil(share.expiresAt)}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden />
                    <span>Shared securely with a private link</span>
                  </>
                )}
                {share.requiresPassword ? (
                  <>
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1">
                      <Lock className="h-3 w-3" aria-hidden /> Password protected
                    </span>
                  </>
                ) : null}
              </span>
              <Link to="/" className="font-medium text-accent hover:underline">
                Share your own files with AirDrive
              </Link>
            </div>
          </div>
        ) : null}
      </main>

      <footer className="px-5 pb-6 text-center text-[11.5px] text-muted">
        Files are served over short-lived signed links. © {new Date().getFullYear()} AirDrive
      </footer>
    </div>
  );
}
