import type { CategoryBucket } from '../lib/types';

export const KIND_COLORS: Record<string, string> = {
  image: '#2f6f62',
  video: '#7a4a8c',
  audio: '#b25a3c',
  pdf: '#b4453c',
  text: '#4a6b8a',
  archive: '#8a6d2e',
  document: '#3f6b9a',
  spreadsheet: '#2f7d5b',
  presentation: '#c0792f',
  other: '#8b8a85'
};

export function kindColor(kind: string): string {
  return KIND_COLORS[kind] ?? KIND_COLORS.other;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function arcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  // Sweep clockwise from startAngle to endAngle.
  const from = polarToCartesian(cx, cy, r, startAngle);
  const to = polarToCartesian(cx, cy, r, endAngle);
  return `M ${from.x} ${from.y} A ${r} ${r} 0 ${largeArc} ${endAngle - startAngle <= 180 ? 0 : 1} ${to.x} ${to.y}`;
}

export function StorageDonut({
  categories,
  percent,
  totalBytes,
  size = 152,
  trackOnly = false
}: {
  categories: CategoryBucket[];
  percent: number;
  totalBytes: number;
  size?: number;
  trackOnly?: boolean;
}) {
  const cx = 60;
  const cy = 60;
  const radius = 44;
  const stroke = 13;
  const circumference = 2 * Math.PI * radius;
  const visible = trackOnly ? [] : categories.filter((bucket) => bucket.bytes > 0);
  const sum = visible.reduce((acc, bucket) => acc + bucket.bytes, 0) || totalBytes || 1;

  let cursor = 0;
  const segments = visible.map((bucket) => {
    const fraction = bucket.bytes / sum;
    const length = Math.max(0.8, fraction * circumference);
    const offset = cursor;
    cursor += length;
    return { kind: bucket.kind, label: bucket.label, length, offset, color: kindColor(bucket.kind) };
  });

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label="Storage usage by file type">
        <circle cx={cx} cy={cy} r={radius} fill="none" stroke="#edecea" strokeWidth={stroke} />
        {segments.length === 0 ? (
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="#2a6b60"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${Math.max(0.01, (Math.min(100, Math.max(0, percent)) / 100) * circumference)} ${circumference}`}
            transform={`rotate(-90 ${cx} ${cy})`}
            opacity={0.25}
          />
        ) : (
          segments.map((segment) => (
            <circle
              key={segment.kind}
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth={stroke}
              strokeDasharray={`${segment.length} ${circumference - segment.length}`}
              strokeDashoffset={-segment.offset}
              transform={`rotate(-90 ${cx} ${cy})`}
            />
          ))
        )}
        {segments.length > 1 && sum > 0 ? (
          // Subtle separators improve legibility where two large slices touch.
          (() => {
            let acc = 0;
            return segments.slice(0, -1).map((segment) => {
              acc += segment.length;
              const angle = (acc / circumference) * 360;
              const p1 = polarToCartesian(cx, cy, radius - stroke / 2, angle);
              const p2 = polarToCartesian(cx, cy, radius + stroke / 2, angle);
              return (
                <line
                  key={`sep-${segment.kind}`}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
              );
            });
          })()
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[20px] font-semibold leading-none tracking-[-0.02em] text-ink">
          {Math.round(Math.min(100, Math.max(0, percent)))}%
        </span>
        <span className="mt-1 text-[11px] font-medium text-muted">used</span>
      </div>
    </div>
  );
}
