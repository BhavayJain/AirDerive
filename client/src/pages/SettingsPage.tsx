import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BadgeCheck,
  Check,
  KeyRound,
  Laptop,
  LogOut,
  Mail,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserRound
} from 'lucide-react';
import { PageHeader, SettingsTabs, errorToToast } from '../components/AppShell';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Field, Input, Skeleton, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { formatDate, formatDateTime, formatRelative } from '../lib/format';
import type { AuditRecord, SessionInfo } from '../lib/types';

const AUDIT_LABELS: Record<string, string> = {
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in attempt',
  'auth.logout': 'Signed out',
  'auth.register': 'Account created',
  'auth.email_verified': 'Email verified',
  'auth.password_changed': 'Password changed',
  'auth.password_reset': 'Password reset',
  'auth.password_reset_requested': 'Password reset requested',
  'account.profile_updated': 'Profile updated',
  'account.deleted': 'Account deleted',
  'session.revoked': 'Session revoked',
  'session.revoked_others': 'Other sessions revoked',
  'file.uploaded': 'File uploaded',
  'file.downloaded': 'File downloaded',
  'file.renamed': 'File renamed',
  'file.moved': 'File moved',
  'file.trashed': 'File moved to trash',
  'file.restored': 'File restored',
  'file.purged': 'File permanently deleted',
  'file.upload_blocked': 'Upload blocked',
  'folder.created': 'Folder created',
  'folder.trashed': 'Folder moved to trash',
  'folder.purged': 'Folder permanently deleted',
  'trash.restored': 'Trash restored',
  'trash.purged': 'Trash emptied',
  'share.created': 'Sharing link created',
  'share.updated': 'Sharing link updated',
  'share.revoked': 'Sharing link revoked',
  'share.deleted': 'Sharing link deleted',
  'share.viewed': 'Sharing link viewed',
  'share.downloaded': 'Shared file downloaded',
  'share.unlocked': 'Sharing link unlocked',
  'share.unlock_failed': 'Wrong link password'
};

function auditTone(action: string): 'neutral' | 'accent' | 'danger' | 'warn' {
  if (action.includes('failed') || action.includes('blocked')) return 'danger';
  if (action.includes('revoked') || action.includes('deleted') || action.includes('purged')) return 'warn';
  if (action.startsWith('share.')) return 'accent';
  return 'neutral';
}

function deviceLabel(userAgent: string | null): string {
  if (!userAgent) return 'Unknown device';
  const ua = userAgent.toLowerCase();
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome/') && !ua.includes('chromium')
      ? 'Chrome'
      : ua.includes('firefox/')
        ? 'Firefox'
        : ua.includes('safari/')
          ? 'Safari'
          : 'Browser';
  const os = ua.includes('iphone') || ua.includes('ipad')
    ? 'iOS'
    : ua.includes('android')
      ? 'Android'
      : ua.includes('mac os')
        ? 'macOS'
        : ua.includes('windows')
          ? 'Windows'
          : ua.includes('linux')
            ? 'Linux'
            : '';
  return os ? `${browser} on ${os}` : browser;
}

// ── Account tab ──────────────────────────────────────────────────────────────

function AccountTab() {
  const { user, setUser, refresh, config, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [resending, setResending] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setName(user?.name ?? '');
  }, [user?.name]);

  const dirty = user ? name.trim() !== user.name : false;
  const verified = Boolean(user?.emailVerifiedAt);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    if (!dirty || savingProfile) return;
    setSavingProfile(true);
    try {
      const res = await api.updateProfile({ name: name.trim() });
      await refresh();
      toast.success('Profile updated', 'Your display name has been saved.');
    } catch (err) {
      toast.error('Could not update profile', errorToToast(err, 'Please try again.'));
    } finally {
      setSavingProfile(false);
    }
  }

  async function resend() {
    setResending(true);
    try {
      const res = await api.resendVerification();
      if (res.alreadyVerified) {
        await refresh();
        toast.info('Email already verified');
      } else if (res.emailVerification?.verificationUrl) {
        toast.success('Verification link ready', 'Open the verification link shown in your inbox or server logs.');
      } else if (res.emailVerification?.sent) {
        toast.success('Verification email sent', 'Check your inbox and follow the link to verify.');
      } else {
        toast.info('Email delivery is not configured', 'Ask your administrator to configure SMTP to receive verification emails.');
      }
    } catch (err) {
      toast.error('Could not resend verification', errorToToast(err, 'Please try again later.'));
    } finally {
      setResending(false);
    }
  }

  async function confirmDelete() {
    if (!user) return;
    setDeleting(true);
    try {
      await api.deleteAccount({ password: deletePassword, confirmEmail: deleteEmail.trim() });
      await logout();
      navigate('/');
    } catch (err) {
      toast.error('Could not delete account', errorToToast(err, 'Please check your password and try again.'));
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card className="p-6">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[16px] font-semibold text-accent">
            {(user?.name ?? 'A')
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toUpperCase() ?? '')
              .join('')}
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-ink">Profile</h2>
            <p className="text-[13px] text-ink-soft">Your name appears in the app and on account activity.</p>
          </div>
        </div>
        <form onSubmit={saveProfile} className="mt-5 max-w-md space-y-4">
          <Field label="Display name" htmlFor="settings-name">
            {(id) => (
              <Input
                id={id}
                autoComplete="name"
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                placeholder="Your name"
              />
            )}
          </Field>
          <div className="flex items-center gap-2">
            <Button type="submit" loading={savingProfile} disabled={!dirty || name.trim().length < 2}>
              Save changes
            </Button>
            {dirty ? (
              <Button variant="ghost" onClick={() => setName(user?.name ?? '')} disabled={savingProfile}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      <Card className="p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Mail className="mt-0.5 h-5 w-5 text-muted" aria-hidden />
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Email address</h2>
              <p className="text-[13px] text-ink-soft">{user?.email}</p>
            </div>
          </div>
          {verified ? (
            <Badge tone="accent">
              <BadgeCheck className="h-3 w-3" aria-hidden /> Verified
            </Badge>
          ) : (
            <Badge tone="warn">Unverified</Badge>
          )}
        </div>
        {!verified ? (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-line bg-canvas/60 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              Verify your email to secure account recovery.
              {config && !config.emailDelivery.configured
                ? ' Email delivery is not configured on this server, so verification links are written to the server log.'
                : ' We will send a verification link to your inbox.'}
            </p>
            <Button variant="outline" size="sm" loading={resending} onClick={resend}>
              Resend verification
            </Button>
          </div>
        ) : (
          <p className="mt-3 text-[12.5px] text-muted">
            Verified {user?.emailVerifiedAt ? formatDate(user.emailVerifiedAt) : ''}. Changing the email address is
            not supported yet.
          </p>
        )}
      </Card>

      <Card className="border-danger/25 p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 text-danger" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-ink">Delete account</h2>
            <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink-soft">
              Permanently delete your account, your files, folders, sharing links and history. This action cannot be
              undone and removes all data immediately.
            </p>
            <Button
              variant="danger"
              className="mt-4"
              icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />}
              onClick={() => {
                setDeletePassword('');
                setDeleteEmail('');
                setDeleteOpen(true);
              }}
            >
              Delete account
            </Button>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete your AirDrive account?"
        description="This permanently removes your account and every stored file. Existing sharing links stop working instantly. This cannot be undone."
        confirmLabel={deleting ? 'Deleting…' : 'Permanently delete'}
        danger
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => {
          if (!deleting) setDeleteOpen(false);
        }}
      />
      {deleteOpen ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-ink/25"
            aria-hidden
            onClick={() => {
              if (!deleting) setDeleteOpen(false);
            }}
          />
          <div className="relative z-10 w-full max-w-sm rounded-2xl border border-line bg-surface p-5 shadow-lifted">
            <h3 className="text-[14px] font-semibold text-ink">Confirm with your password</h3>
            <p className="mt-1 text-[12.5px] text-ink-soft">
              Type your password and email address to confirm. This step prevents accidental deletion.
            </p>
            <div className="mt-4 space-y-3">
              <Field label="Password" htmlFor="delete-password">
                {(id) => (
                  <Input
                    id={id}
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(event) => setDeletePassword(event.target.value)}
                  />
                )}
              </Field>
              <Field label="Email address" htmlFor="delete-email">
                {(id) => (
                  <Input
                    id={id}
                    type="email"
                    autoComplete="off"
                    value={deleteEmail}
                    onChange={(event) => setDeleteEmail(event.target.value)}
                    placeholder={user?.email ?? ''}
                  />
                )}
              </Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDeleteOpen(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deleting}
                disabled={!deletePassword || !deleteEmail.trim() || deleteEmail.trim().toLowerCase() !== user?.email.toLowerCase()}
                onClick={confirmDelete}
              >
                Delete everything
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── Security tab ─────────────────────────────────────────────────────────────

function SecurityTab() {
  const { user, config, refreshConfig } = useAuth();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changing, setChanging] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [audit, setAudit] = useState<AuditRecord[] | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [limits, setLimits] = useState<{
    maxUploadBytes: number;
    sessionTtlDays: number;
    signedUrlTtlSeconds: number;
  } | null>(null);

  const loadSecurity = useCallback(async () => {
    const [sessionRes, auditRes, limitsRes] = await Promise.all([
      api.sessions().catch(() => null),
      api.audit(30).catch(() => null),
      api.limits().catch(() => null)
    ]);
    if (sessionRes) setSessions(sessionRes.sessions);
    if (auditRes) setAudit(auditRes.entries);
    if (limitsRes) setLimits(limitsRes);
  }, []);

  useEffect(() => {
    void loadSecurity();
    void refreshConfig();
  }, [loadSecurity, refreshConfig]);

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    if (changing) return;
    if (newPassword.length < 10) {
      toast.error('Password too short', 'Use at least 10 characters for your new password.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match', 'Re-enter your new password to confirm.');
      return;
    }
    setChanging(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed', 'All other sessions remain signed in until you revoke them.');
      await loadSecurity();
    } catch (err) {
      toast.error('Could not change password', errorToToast(err, 'Your current password may be incorrect.'));
    } finally {
      setChanging(false);
    }
  }

  async function revoke(session: SessionInfo) {
    setRevokingId(session.id);
    try {
      const res = await api.revokeSession(session.id);
      if (res.currentRevoked) {
        window.location.assign('/login');
        return;
      }
      setSessions((prev) => (prev ? prev.filter((s) => s.id !== session.id) : prev));
      toast.success('Session revoked');
      await loadSecurity();
    } catch (err) {
      toast.error('Could not revoke session', errorToToast(err, 'Please try again.'));
    } finally {
      setRevokingId(null);
    }
  }

  async function revokeOthers() {
    setRevokingOthers(true);
    try {
      await api.revokeOtherSessions();
      setSessions((prev) => (prev ? prev.filter((s) => s.current) : prev));
      toast.success('Other sessions signed out', 'Every other device needs to sign in again.');
      await loadSecurity();
    } catch (err) {
      toast.error('Could not revoke sessions', errorToToast(err, 'Please try again.'));
    } finally {
      setRevokingOthers(false);
    }
  }

  const otherSessions = (sessions ?? []).filter((s) => !s.current);

  return (
    <div className="space-y-5">
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <KeyRound className="mt-0.5 h-5 w-5 text-muted" aria-hidden />
          <div>
            <h2 className="text-[15px] font-semibold text-ink">Change password</h2>
            <p className="text-[13px] text-ink-soft">
              Passwords are hashed with Argon2id. Use at least 10 characters and avoid reuse.
            </p>
          </div>
        </div>
        <form onSubmit={changePassword} className="mt-5 max-w-md space-y-4">
          <Field label="Current password" htmlFor="current-password">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
              />
            )}
          </Field>
          <Field label="New password" htmlFor="new-password" hint="Minimum 10 characters.">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                minLength={10}
              />
            )}
          </Field>
          <Field label="Confirm new password" htmlFor="confirm-password">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            )}
          </Field>
          <Button
            type="submit"
            loading={changing}
            disabled={!currentPassword || !newPassword || !confirmPassword}
          >
            Update password
          </Button>
        </form>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <MonitorSmartphone className="mt-0.5 h-5 w-5 text-muted" aria-hidden />
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Active sessions</h2>
              <p className="text-[13px] text-ink-soft">Devices currently signed in to your account.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />}
              onClick={() => void loadSecurity()}
            >
              Refresh
            </Button>
            {otherSessions.length > 0 ? (
              <Button
                variant="outline"
                size="sm"
                loading={revokingOthers}
                icon={<LogOut className="h-3.5 w-3.5" aria-hidden />}
                onClick={revokeOthers}
              >
                Sign out other sessions
              </Button>
            ) : null}
          </div>
        </div>
        {sessions === null ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : sessions.length === 0 ? (
          <EmptyState
            icon={<Laptop className="h-5 w-5" aria-hidden />}
            title="No sessions found"
            description="There are no recorded sessions for your account."
          />
        ) : (
          <ul className="divide-y divide-line">
            {sessions.map((session) => (
              <li key={session.id} className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-muted">
                    <Laptop className="h-4 w-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
                      {deviceLabel(session.userAgent)}
                      {session.current ? <Badge tone="accent">This device</Badge> : null}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {session.ip ?? 'Unknown IP'} · Active {formatRelative(session.lastSeenAt)} · Started{' '}
                      {formatDate(session.createdAt)} · Expires {formatDate(session.expiresAt)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-12 sm:pl-0">
                  {revokingId === session.id ? (
                    <Spinner />
                  ) : (
                    <Button
                      variant={session.current ? 'ghost' : 'outline'}
                      size="sm"
                      icon={<LogOut className="h-3.5 w-3.5" aria-hidden />}
                      onClick={() => void revoke(session)}
                    >
                      {session.current ? 'Sign out this device' : 'Sign out'}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-6">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-semibold text-ink">Security settings</h2>
            <p className="mt-1 text-[13px] text-ink-soft">
              The controls protecting your drive. These are enforced on the server for every request.
            </p>
            <dl className="mt-4 grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2">
              <div className="flex items-center justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-ink-soft">Password hashing</dt>
                <dd className="flex items-center gap-1.5 font-medium text-ink">
                  <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> Argon2id
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-ink-soft">Session lifetime</dt>
                <dd className="font-medium text-ink">
                  {limits ? `${limits.sessionTtlDays} days` : config ? '—' : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-ink-soft">Signed download URLs</dt>
                <dd className="font-medium text-ink">
                  {limits ? `${limits.signedUrlTtlSeconds}s` : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-ink-soft">HTTP cookies</dt>
                <dd className="flex items-center gap-1.5 font-medium text-ink">
                  <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> HttpOnly · SameSite
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-ink-soft">Storage driver</dt>
                <dd className="font-medium text-ink">
                  {config?.storageDriver === 's3' ? 'Private S3-compatible bucket' : 'Private server storage'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-line pb-2.5">
                <dt className="text-ink-soft">Malware scanning</dt>
                <dd className="font-medium text-ink">
                  {config?.malwareScanning === 'clamav'
                    ? 'ClamAV'
                    : config?.malwareScanning === 'heuristic'
                      ? 'Heuristic checks (EICAR, executables)'
                      : 'Disabled'}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-[12px] leading-relaxed text-muted">
              Transport is encrypted with HTTPS in production. Files are stored privately; server-side encryption at
              rest depends on your storage provider. AirDrive does not claim client-side or end-to-end encryption.
            </p>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-start gap-3">
            <Activity className="mt-0.5 h-5 w-5 text-muted" aria-hidden />
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Recent account activity</h2>
              <p className="text-[13px] text-ink-soft">
                Audit trail for sign-ins, file operations and sharing changes.
              </p>
            </div>
          </div>
          <Badge tone="neutral">{user?.email ?? ''}</Badge>
        </div>
        {audit === null ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : audit.length === 0 ? (
          <EmptyState
            icon={<Activity className="h-5 w-5" aria-hidden />}
            title="No activity recorded yet"
            description="Actions like sign-ins, uploads and share changes will appear here."
          />
        ) : (
          <ul className="divide-y divide-line">
            {audit.map((entry) => (
              <li key={entry.id} className="flex items-start justify-between gap-4 px-5 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <Badge tone={auditTone(entry.action)} className="mt-0.5">
                    {AUDIT_LABELS[entry.action] ?? entry.action}
                  </Badge>
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] text-ink-soft">
                      {entry.targetType ? `${entry.targetType}${entry.targetId ? ` · ${entry.targetId}` : ''}` : 'Account'}
                      {entry.ip ? ` · ${entry.ip}` : ''}
                    </p>
                    {entry.userAgent ? (
                      <p className="truncate text-[11.5px] text-muted">{deviceLabel(entry.userAgent)}</p>
                    ) : null}
                  </div>
                </div>
                <time className="shrink-0 text-[12px] tabular-nums text-muted" dateTime={entry.createdAt}>
                  {formatDateTime(entry.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="text-center text-[12px] text-muted">
        Need storage details? <Link to="/app/storage" className="font-medium text-accent hover:underline">Open storage management</Link>
      </p>
    </div>
  );
}

export function SettingsPage({ tab }: { tab: 'account' | 'security' }) {
  return (
    <div className="animate-fade-in">
      <PageHeader
        title={tab === 'account' ? 'Account settings' : 'Security settings'}
        description={
          tab === 'account'
            ? 'Manage your profile, email verification and account lifecycle.'
            : 'Protect your account with a strong password and review active sessions.'
        }
      />
      <SettingsTabs />
      {tab === 'account' ? <AccountTab /> : <SecurityTab />}
    </div>
  );
}
