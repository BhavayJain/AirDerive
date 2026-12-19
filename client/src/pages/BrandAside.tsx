import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen flex-col bg-canvas">
      <div className="grid-paper pointer-events-none absolute inset-x-0 top-0 h-72 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <header className="relative z-10 px-5 py-5 sm:px-8">
        <Logo />
      </header>
      <main className="relative z-10 flex flex-1 items-start justify-center px-5 pb-16 pt-6 sm:items-center sm:pt-0">
        <div className="w-full max-w-[420px] animate-fade-up">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-7">
            <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-ink">{title}</h1>
            {subtitle ? <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-soft">{subtitle}</p> : null}
            <div className="mt-6">{children}</div>
          </div>
          {footer ? <div className="mt-5 text-center text-[13px] text-ink-soft">{footer}</div> : null}
        </div>
      </main>
      <footer className="relative z-10 px-5 py-6 text-center text-[12px] text-muted">
        <Link to="/" className="transition-colors hover:text-ink">
          ← Back to airdrive home
        </Link>
      </footer>
    </div>
  );
}
