import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Cloud,
  FileText,
  KeyRound,
  Lock,
  ScanSearch,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../lib/auth';

const FEATURES = [
  {
    icon: Upload,
    title: 'Drag, drop, done',
    body: 'Upload files up to several gigabytes with resumable multipart transfers and honest progress. Interrupted uploads pick up where they left off.'
  },
  {
    icon: Share2,
    title: 'Private sharing links',
    body: 'Share any file with a revocable link. Add an expiry date, a passphrase, or disable downloads entirely — you stay in control.'
  },
  {
    icon: ShieldCheck,
    title: 'Locked down by default',
    body: 'Every file operation is authorised server-side against your account. Storage objects are never public; downloads use short-lived signed URLs.'
  },
  {
    icon: ScanSearch,
    title: 'Malware scanning',
    body: 'Uploads can be inspected with ClamAV when configured, and blocked before they ever reach your library.'
  },
  {
    icon: Trash2,
    title: 'Forgiving trash',
    body: 'Deleted files rest safely for 30 days. Restore them in one click, or purge them permanently when you are sure.'
  },
  {
    icon: KeyRound,
    title: 'Sessions you can see',
    body: 'Review every active session, revoke devices you no longer recognise, and keep an audit log of important account activity.'
  }
];

const PREVIEW_ROWS = [
  { name: 'Q4 Board Pack.pdf', meta: '4.2 MB · PDF', tint: 'text-[#b4442e] bg-danger-soft' },
  { name: 'Studio Portraits.png', meta: '12.8 MB · Image', tint: 'text-[#2a6b60] bg-accent-soft' },
  { name: 'Product Roadmap.xlsx', meta: '1.1 MB · Sheet', tint: 'text-[#3f6212] bg-[#eef4e4]' },
  { name: 'Launch Film.mp4', meta: '184 MB · Video', tint: 'text-[#7c3b6e] bg-[#f6ebf3]' },
  { name: 'Brand Notes.txt', meta: '12 KB · Text', tint: 'text-ink-soft bg-subtle' }
];

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-7 text-[13.5px] text-ink-soft sm:flex">
            <a href="#features" className="transition-colors hover:text-ink">
              Features
            </a>
            <a href="#security" className="transition-colors hover:text-ink">
              Security
            </a>
            <a href="#how" className="transition-colors hover:text-ink">
              How it works
            </a>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link
                to="/app"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white shadow-hairline transition-colors hover:bg-accent-hover"
              >
                Open your drive
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex h-9 items-center rounded-lg px-3 text-sm font-medium text-ink-soft transition-colors hover:bg-subtle hover:text-ink"
                >
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-medium text-white shadow-hairline transition-colors hover:bg-accent-hover"
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="grid-paper pointer-events-none absolute inset-x-0 top-0 h-[560px] opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
          <div className="relative mx-auto grid max-w-6xl gap-14 px-5 pt-16 pb-20 sm:px-8 sm:pt-24 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-10">
            <div className="animate-fade-up">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-ink-soft shadow-hairline">
                <Lock className="h-3.5 w-3.5 text-accent" aria-hidden />
                Private by architecture
              </span>
              <h1 className="mt-6 text-balance text-4xl font-semibold leading-[1.08] tracking-[-0.035em] text-ink sm:text-5xl lg:text-[3.4rem]">
                Your files, calmly under control.
              </h1>
              <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-ink-soft">
                AirDrive is secure cloud storage for documents, photos and media. Organise everything
                in folders, preview files in place, and share them with private links that expire
                on your terms.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to={user ? '/app' : '/register'}
                  className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-medium text-white shadow-hairline transition-colors hover:bg-accent-hover"
                >
                  {user ? 'Open your drive' : 'Create your drive'}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
                <Link
                  to={user ? '/app/files' : '/login'}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-line-strong bg-surface px-5 text-sm font-medium text-ink shadow-hairline transition-colors hover:bg-subtle"
                >
                  {user ? 'Browse files' : 'Sign in'}
                </Link>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-ink-soft">
                {['Argon2id password hashing', 'Signed download URLs', '30-day trash retention'].map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-accent" aria-hidden />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {/* Product preview */}
            <div className="relative animate-fade-up [animation-delay:120ms]">
              <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-lifted">
                <div className="flex items-center justify-between border-b border-line px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                    <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                    <span className="h-2.5 w-2.5 rounded-full bg-line-strong" />
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-md border border-line bg-canvas px-2.5 py-1 text-[11px] text-muted">
                    <Lock className="h-3 w-3" aria-hidden />
                    app.airdrive · private
                  </div>
                  <span className="w-12" />
                </div>
                <div className="grid grid-cols-[168px_1fr] text-left">
                  <aside className="hidden border-r border-line p-3 sm:block">
                    {['All files', 'Recent', 'Starred', 'Shared', 'Trash'].map((label, index) => (
                      <div
                        key={label}
                        className={`mb-0.5 flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] ${
                          index === 0 ? 'bg-accent-soft font-medium text-accent' : 'text-ink-soft'
                        }`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${index === 0 ? 'bg-accent' : 'bg-line-strong'}`} />
                        {label}
                      </div>
                    ))}
                    <div className="mt-5 rounded-lg border border-line bg-canvas p-3">
                      <p className="text-[11px] font-medium text-ink-soft">Storage</p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-subtle">
                        <div className="h-full w-[42%] rounded-full bg-accent" />
                      </div>
                      <p className="mt-2 text-[11px] text-muted">42.1 GB of 100 GB</p>
                    </div>
                  </aside>
                  <div className="p-4 sm:p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <div>
                        <p className="text-[13px] font-semibold text-ink">All files</p>
                        <p className="text-[11.5px] text-muted">24 items · 42.1 GB</p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-[11.5px] font-medium text-white">
                        <Upload className="h-3 w-3" aria-hidden /> Upload
                      </span>
                    </div>
                    <div className="space-y-1">
                      {PREVIEW_ROWS.map((row) => (
                        <div
                          key={row.name}
                          className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-subtle/70"
                        >
                          <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${row.tint}`}>
                            <FileText className="h-4 w-4" aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] font-medium text-ink">{row.name}</p>
                            <p className="text-[11px] text-muted">{row.meta}</p>
                          </div>
                          <span className="hidden text-[11px] text-muted sm:block">2 days ago</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="absolute -bottom-5 -left-4 hidden items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-lifted sm:flex">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Cloud className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="text-[11.5px] font-medium text-ink">Upload complete</p>
                  <p className="text-[10.5px] text-muted">Encrypted in transit · scanned</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-accent">Everything you need</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-[2.1rem]">
                Storage that behaves like a well-made tool.
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">
                No clutter, no dark patterns. Just the operations you expect, executed carefully and
                backed by a real database and real storage.
              </p>
            </div>
            <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title} className="bg-surface p-7 transition-colors hover:bg-canvas/70">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-canvas text-accent">
                    <feature.icon className="h-[18px] w-[18px]" aria-hidden />
                  </span>
                  <h3 className="mt-5 text-[15px] font-semibold text-ink">{feature.title}</h3>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">{feature.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="border-t border-line bg-canvas">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
            <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
              <div>
                <p className="text-[13px] font-medium uppercase tracking-[0.14em] text-accent">Getting started</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-[2.1rem]">
                  Three steps to a tidier digital life.
                </h2>
                <ol className="mt-8 space-y-6">
                  {[
                    {
                      title: 'Create your account',
                      body: 'Register with your email, verify it, and your private drive is ready instantly.'
                    },
                    {
                      title: 'Upload and organise',
                      body: 'Drag files into folders, star what matters, and find anything with instant search.'
                    },
                    {
                      title: 'Share on your terms',
                      body: 'Generate a private link, choose an expiry, add a passphrase, and revoke it whenever you like.'
                    }
                  ].map((step, index) => (
                    <li key={step.title} className="flex gap-4">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent-ring bg-accent-soft text-[13px] font-semibold text-accent">
                        {index + 1}
                      </span>
                      <div>
                        <p className="text-[15px] font-semibold text-ink">{step.title}</p>
                        <p className="mt-1 text-[13.5px] leading-relaxed text-ink-soft">{step.body}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
              <div id="security" className="rounded-2xl border border-line bg-surface p-8 shadow-card">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent">
                    <ShieldCheck className="h-[18px] w-[18px]" aria-hidden />
                  </span>
                  <h3 className="text-[17px] font-semibold text-ink">Security, stated plainly</h3>
                </div>
                <ul className="mt-6 space-y-4 text-[13.5px] leading-relaxed text-ink-soft">
                  <li className="flex gap-3">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span>
                      <strong className="font-medium text-ink">Passwords</strong> are hashed with Argon2id and never
                      stored or logged in plain text.
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span>
                      <strong className="font-medium text-ink">Sessions</strong> ride in an HttpOnly, SameSite cookie;
                      only a hash of each session token is kept server-side.
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span>
                      <strong className="font-medium text-ink">Files</strong> are stored privately and served only
                      through short-lived signed URLs after an ownership check.
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span>
                      <strong className="font-medium text-ink">Honest encryption</strong> — traffic is encrypted in
                      transit (HTTPS) and storage can be encrypted at rest. AirDrive does not claim
                      end-to-end or client-side encryption.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-20 text-center sm:px-8">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-3 py-1 text-xs font-medium text-ink-soft">
              <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden />
              Ready when you are
            </span>
            <h2 className="mx-auto mt-5 max-w-2xl text-3xl font-semibold tracking-[-0.025em] text-ink sm:text-[2.1rem]">
              Give your files a calmer home.
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-[15px] text-ink-soft">
              Create an account in under a minute. Your first gigabyte is waiting.
            </p>
            <Link
              to={user ? '/app' : '/register'}
              className="mt-8 inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-6 text-sm font-medium text-white shadow-hairline transition-colors hover:bg-accent-hover"
            >
              {user ? 'Open your drive' : 'Create your drive'}
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-canvas">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 text-[12.5px] text-muted sm:flex-row sm:px-8">
          <Logo small />
          <p>Private cloud storage. Built for calm, kept secure.</p>
          <div className="flex items-center gap-5">
            <a href="#features" className="transition-colors hover:text-ink">
              Features
            </a>
            <a href="#security" className="transition-colors hover:text-ink">
              Security
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
