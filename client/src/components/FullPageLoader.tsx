import { Spinner } from './ui';

export function FullPageLoader({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas">
      <div className="flex flex-col items-center gap-3 animate-fade-in">
        <Spinner className="h-5 w-5" />
        <p className="text-[13px] text-ink-soft">{label}</p>
      </div>
    </div>
  );
}
