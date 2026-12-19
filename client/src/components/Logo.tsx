import { Link } from 'react-router-dom';

export function LogoMark({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-[10px] bg-accent text-white shadow-hairline ${className}`}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" fill="none" className="h-[58%] w-[58%]">
        <path
          d="M7.2 17.5h9.6a3.7 3.7 0 0 0 .55-7.36A5.4 5.4 0 0 0 6.6 9.2a4.15 4.15 0 0 0 .6 8.3Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path d="M12 14.6V9.4m0 0-2 2m2-2 2 2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <Link to="/" className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-accent">
      <LogoMark className={small ? 'h-6.5 w-6.5 rounded-lg' : 'h-8 w-8'} />
      <span className={`font-semibold tracking-[-0.02em] text-ink ${small ? 'text-[15px]' : 'text-[17px]'}`}>
        AirDrive
      </span>
    </Link>
  );
}
