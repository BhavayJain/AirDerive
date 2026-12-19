import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Logo } from '../components/Logo';
import { Button } from '../components/ui';
import { useAuth } from '../lib/auth';

export function NotFoundPage() {
  const { user } = useAuth();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-6 text-center">
      <Link to="/" aria-label="AirDrive home">
        <Logo />
      </Link>
      <p className="mt-10 text-[12px] font-semibold uppercase tracking-[0.16em] text-muted">Error 404</p>
      <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.02em] text-ink sm:text-[34px]">
        This page doesn&apos;t exist
      </h1>
      <p className="mt-3 max-w-md text-[14px] leading-relaxed text-ink-soft">
        The page you were looking for may have been moved, or the link is no longer valid. Your files
        are safe.
      </p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
        <Link to="/">
          <Button variant="outline" icon={<ArrowLeft className="h-4 w-4" aria-hidden />}>
            Back to home
          </Button>
        </Link>
        <Link to={user ? '/app' : '/login'}>
          <Button>{user ? 'Open my dashboard' : 'Sign in'}</Button>
        </Link>
      </div>
    </div>
  );
}
