import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, MailCheck, ShieldCheck } from 'lucide-react';
import { AuthLayout } from './BrandAside';
import { Button, Field, Input } from '../components/ui';
import { api, ApiError, errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import type { AuthResponse } from '../lib/types';

type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

function PasswordInput({
  id,
  value,
  onChange,
  placeholder = 'Enter your password',
  autoComplete = 'current-password',
  invalid
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  invalid?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        invalid={invalid}
        className="pr-10"
        required
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted transition-colors hover:text-ink"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

function PasswordStrength({ password }: { password: string }) {
  const score = useMemo(() => {
    if (!password) return 0;
    let points = 0;
    if (password.length >= 10) points += 1;
    if (password.length >= 14) points += 1;
    if (/[A-Z]/.test(password) && /[a-z]/.test(password)) points += 1;
    if (/[0-9]/.test(password)) points += 1;
    if (/[^A-Za-z0-9]/.test(password)) points += 1;
    return Math.min(points, 4);
  }, [password]);
  const labels = ['Too short', 'Acceptable', 'Good', 'Strong', 'Very strong'];
  const tones = ['bg-line-strong', 'bg-[#c98a2b]', 'bg-accent/70', 'bg-accent', 'bg-accent'];
  if (!password) return null;
  return (
    <div className="mt-2">
      <div className="flex gap-1">
        {[0, 1, 2, 3].map((index) => (
          <span
            key={index}
            className={`h-1 flex-1 rounded-full ${index < score ? tones[score] : 'bg-subtle'}`}
          />
        ))}
      </div>
      <p className="mt-1.5 text-[11.5px] text-muted">
        {password.length < 10 ? 'Use at least 10 characters.' : `Strength: ${labels[score]}`}
      </p>
    </div>
  );
}

export function AuthPages({ mode }: { mode: Mode }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const toast = useToast();
  const { setUser, refresh, user } = useAuth();

  // ── Login ──
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');

  // ── Register ──
  const [name, setName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regError, setRegError] = useState('');
  const [pendingVerify, setPendingVerify] = useState<{
    email: string;
    sent: boolean;
    verificationUrl: string | null;
    provider: string;
  } | null>(null);

  // ── Forgot / reset ──
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetDone, setResetDone] = useState(false);

  // ── Verify email ──
  const verifyToken = params.get('token') ?? '';
  const [verifyState, setVerifyState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [verifyMessage, setVerifyMessage] = useState('');

  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'verify' || !verifyToken) return;
    let cancelled = false;
    setVerifyState('working');
    api
      .verifyEmail(verifyToken)
      .then(async () => {
        if (cancelled) return;
        setVerifyState('done');
        await refresh();
      })
      .catch((error) => {
        if (cancelled) return;
        setVerifyState('error');
        setVerifyMessage(errorMessage(error, 'This verification link is invalid or has expired.'));
      });
    return () => {
      cancelled = true;
    };
  }, [mode, verifyToken, refresh]);

  const nextPath = useMemo(() => {
    const next = params.get('next');
    if (next && next.startsWith('/') && !next.startsWith('//')) return next;
    return '/app';
  }, [params]);

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setLoginError('');
    setBusy(true);
    try {
      const result = await api.login({ email: loginEmail, password: loginPassword });
      setUser(result.user);
      toast.success(`Welcome back, ${result.user.name.split(' ')[0]}`);
      navigate(nextPath, { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        setLoginError(error.message);
      } else {
        setLoginError(errorMessage(error, 'Unable to sign in.'));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(event: FormEvent) {
    event.preventDefault();
    setRegError('');
    if (regPassword.length < 10) {
      setRegError('Use a password with at least 10 characters.');
      return;
    }
    setBusy(true);
    try {
      const result: AuthResponse = await api.register({ name, email: regEmail, password: regPassword });
      setUser(result.user);
      const verification = result.emailVerification;
      if (verification) {
        setPendingVerify({
          email: regEmail,
          sent: verification.sent,
          verificationUrl: verification.verificationUrl ?? null,
          provider: verification.provider
        });
      } else {
        navigate('/app', { replace: true });
      }
      toast.success('Your drive is ready.');
    } catch (error) {
      setRegError(errorMessage(error, 'Unable to create your account.'));
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    try {
      const result = await api.resendVerification();
      if (result.alreadyVerified) {
        toast.info('Your email is already verified.');
      } else if (result.verificationUrl) {
        setPendingVerify((current) =>
          current ? { ...current, verificationUrl: result.verificationUrl ?? null, sent: false } : current
        );
        toast.success('A fresh verification link is ready below.');
      } else {
        toast.success('Verification email sent. Check your inbox.');
      }
    } catch (error) {
      toast.error(errorMessage(error, 'Could not resend the verification email.'));
    }
  }

  async function handleForgot(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.forgotPassword(forgotEmail);
      setForgotSent(true);
    } catch (error) {
      toast.error(errorMessage(error, 'Could not start password reset.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleReset(event: FormEvent) {
    event.preventDefault();
    setResetError('');
    if (resetPasswordValue.length < 10) {
      setResetError('Use a password with at least 10 characters.');
      return;
    }
    if (resetPasswordValue !== resetConfirm) {
      setResetError('The two passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({ token: params.get('token') ?? '', password: resetPasswordValue });
      setResetDone(true);
      toast.success('Password updated. Sign in with your new password.');
    } catch (error) {
      setResetError(errorMessage(error, 'Could not reset your password.'));
    } finally {
      setBusy(false);
    }
  }

  // ── Render ───────────────────────────────────────────────────────────────
  if (mode === 'login') {
    return (
      <AuthLayout
        title="Welcome back"
        subtitle="Sign in to open your private drive."
        footer={
          <>
            New to AirDrive?{' '}
            <Link to="/register" className="font-medium text-accent hover:text-accent-hover">
              Create an account
            </Link>
          </>
        }
      >
        <form onSubmit={handleLogin} className="space-y-4" noValidate>
          <Field label="Email address">
            {(id) => (
              <Input
                id={id}
                type="email"
                value={loginEmail}
                onChange={(event) => setLoginEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            )}
          </Field>
          <Field
            label="Password"
            error={loginError || undefined}
            hint={undefined}
          >
            {(id) => (
              <PasswordInput id={id} value={loginPassword} onChange={setLoginPassword} invalid={Boolean(loginError)} />
            )}
          </Field>
          <div className="-mt-1 text-right">
            <Link to="/forgot-password" className="text-[12.5px] text-ink-soft hover:text-accent">
              Forgot your password?
            </Link>
          </div>
          <Button type="submit" size="lg" loading={busy} className="w-full">
            Sign in
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
        </form>
      </AuthLayout>
    );
  }

  if (mode === 'register') {
    if (pendingVerify) {
      return (
        <AuthLayout
          title="Check your inbox"
          subtitle={
            pendingVerify.sent
              ? `We sent a verification link to ${pendingVerify.email}. You can keep using your drive right away — verifying now keeps your account recoverable.`
              : `Email delivery is not configured on this server yet, so no message was sent to ${pendingVerify.email}. Use the button below to verify directly.`
          }
          footer={
            <>
              Already verified?{' '}
              <Link to="/app" className="font-medium text-accent hover:text-accent-hover">
                Open your drive
              </Link>
            </>
          }
        >
          <div className="space-y-4">
            {pendingVerify.verificationUrl ? (
              <a
                href={pendingVerify.verificationUrl}
                className="flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-medium text-white shadow-hairline transition-colors hover:bg-accent-hover"
              >
                <MailCheck className="h-4 w-4" aria-hidden />
                Verify my email now
              </a>
            ) : (
              <p className="flex items-start gap-2.5 rounded-xl border border-accent-ring bg-accent-soft/60 px-3.5 py-3 text-[13px] leading-relaxed text-ink-soft">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                Sent via {pendingVerify.provider}. The link expires in 24 hours and can only be used once.
              </p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button variant="outline" className="flex-1" onClick={resendVerification}>
                {pendingVerify.sent ? 'Resend email' : 'Generate a new link'}
              </Button>
              <Button variant="primary" className="flex-1" onClick={() => navigate('/app')}>
                Continue to my drive
              </Button>
            </div>
          </div>
        </AuthLayout>
      );
    }

    return (
      <AuthLayout
        title="Create your drive"
        subtitle="One account, one private storage space."
        footer={
          <>
            Already have an account?{' '}
            <Link to="/login" className="font-medium text-accent hover:text-accent-hover">
              Sign in
            </Link>
          </>
        }
      >
        <form onSubmit={handleRegister} className="space-y-4" noValidate>
          <Field label="Full name">
            {(id) => (
              <Input
                id={id}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ada Lovelace"
                autoComplete="name"
                required
              />
            )}
          </Field>
          <Field label="Email address">
            {(id) => (
              <Input
                id={id}
                type="email"
                value={regEmail}
                onChange={(event) => setRegEmail(event.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            )}
          </Field>
          <Field label="Password" error={regError || undefined}>
            {(id) => (
              <>
                <PasswordInput
                  id={id}
                  value={regPassword}
                  onChange={setRegPassword}
                  placeholder="At least 10 characters"
                  autoComplete="new-password"
                  invalid={Boolean(regError)}
                />
                <PasswordStrength password={regPassword} />
              </>
            )}
          </Field>
          <Button type="submit" size="lg" loading={busy} className="w-full">
            Create account
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Button>
          <p className="text-center text-[12px] leading-relaxed text-muted">
            By creating an account you agree to store only content you have the right to keep.
          </p>
        </form>
      </AuthLayout>
    );
  }

  if (mode === 'verify') {
    return (
      <AuthLayout
        title="Email verification"
        subtitle={
          verifyState === 'done'
            ? 'Your email address is confirmed.'
            : verifyState === 'error'
              ? verifyMessage
              : 'Confirming your email address…'
        }
        footer={
          user ? (
            <Link to="/app" className="font-medium text-accent hover:text-accent-hover">
              Go to your drive
            </Link>
          ) : (
            <Link to="/login" className="font-medium text-accent hover:text-accent-hover">
              Sign in
            </Link>
          )
        }
      >
        <div className="flex flex-col items-center py-4 text-center">
          {verifyState === 'done' ? (
            <>
              <CheckCircle2 className="h-10 w-10 text-accent" aria-hidden />
              <p className="mt-3 text-sm text-ink-soft">Thank you — your account is fully set up.</p>
              <Button className="mt-5 w-full" onClick={() => navigate(user ? '/app' : '/login')}>
                Continue
              </Button>
            </>
          ) : verifyState === 'error' ? (
            <>
              <p className="text-sm leading-relaxed text-ink-soft">
                {verifyToken
                  ? 'The link may have expired or already been used.'
                  : 'This page needs a verification token from your email.'}
              </p>
              {user ? (
                <Button variant="outline" className="mt-5 w-full" onClick={resendVerification}>
                  Send a new link
                </Button>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-ink-soft">One moment…</p>
          )}
        </div>
      </AuthLayout>
    );
  }

  if (mode === 'forgot') {
    return (
      <AuthLayout
        title="Reset your password"
        subtitle="Enter your account email and we will send a reset link if it exists."
        footer={
          <Link to="/login" className="font-medium text-accent hover:text-accent-hover">
            Back to sign in
          </Link>
        }
      >
        {forgotSent ? (
          <div className="space-y-4">
            <p className="rounded-xl border border-accent-ring bg-accent-soft/60 px-3.5 py-3 text-[13px] leading-relaxed text-ink-soft">
              If an account exists for <span className="font-medium text-ink">{forgotEmail}</span>, a
              password reset link is on its way. The link expires in one hour.
            </p>
          </div>
        ) : (
          <form onSubmit={handleForgot} className="space-y-4">
            <Field label="Email address">
              {(id) => (
                <Input
                  id={id}
                  type="email"
                  value={forgotEmail}
                  onChange={(event) => setForgotEmail(event.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                />
              )}
            </Field>
            <Button type="submit" size="lg" loading={busy} className="w-full">
              Send reset link
            </Button>
          </form>
        )}
      </AuthLayout>
    );
  }

  // mode === 'reset'
  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Resetting your password signs out every existing session."
      footer={
        <Link to="/login" className="font-medium text-accent hover:text-accent-hover">
          Back to sign in
        </Link>
      }
    >
      {resetDone ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-accent" aria-hidden />
          <p className="text-sm text-ink-soft">Your password has been updated.</p>
          <Button className="w-full" onClick={() => navigate('/login', { replace: true })}>
            Sign in
          </Button>
        </div>
      ) : !params.get('token') ? (
        <p className="text-sm leading-relaxed text-ink-soft">
          This page needs a reset token from your email.{' '}
          <Link to="/forgot-password" className="font-medium text-accent">
            Request a new link
          </Link>
          .
        </p>
      ) : (
        <form onSubmit={handleReset} className="space-y-4" noValidate>
          <Field label="New password" error={resetError || undefined}>
            {(id) => (
              <>
                <PasswordInput
                  id={id}
                  value={resetPasswordValue}
                  onChange={setResetPasswordValue}
                  placeholder="At least 10 characters"
                  autoComplete="new-password"
                  invalid={Boolean(resetError)}
                />
                <PasswordStrength password={resetPasswordValue} />
              </>
            )}
          </Field>
          <Field label="Confirm new password">
            {(id) => (
              <PasswordInput
                id={id}
                value={resetConfirm}
                onChange={setResetConfirm}
                placeholder="Repeat your password"
                autoComplete="new-password"
              />
            )}
          </Field>
          <Button type="submit" size="lg" loading={busy} className="w-full">
            Update password
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
