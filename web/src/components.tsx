import { useState, type ReactNode } from 'react';

/// A code sample with a copy button, in tabs when there is more than one language.
export function Code({ samples }: { samples: ReadonlyArray<{ label: string; code: string }> }): JSX.Element {
  const [shown, setShown] = useState(0);
  const sample = samples[shown] ?? samples[0];
  return (
    <div className="code">
      <div className="code__bar">
        <div className="code__tabs" role="tablist">
          {samples.map((entry, index) => (
            <button
              key={entry.label}
              type="button"
              role="tab"
              aria-selected={index === shown}
              className={index === shown ? 'is-current' : ''}
              onClick={() => setShown(index)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <CopyButton text={sample?.code ?? ''} />
      </div>
      <pre>
        <code>{sample?.code}</code>
      </pre>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }): JSX.Element {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--small"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export function Notice({ tone, children }: { tone: 'ok' | 'warn' | 'stop'; children: ReactNode }): JSX.Element {
  return (
    <div className={`notice notice--${tone}`} role={tone === 'stop' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}

export function Problem({ message }: { message: string | null }): JSX.Element | null {
  return message === null ? null : <Notice tone="stop">{message}</Notice>;
}

export const Format = {
  count(value: number): string {
    return new Intl.NumberFormat('en-IN').format(value);
  },
  date(value: string): string {
    return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  },
  ago(value: string): string {
    const seconds = Math.max(0, (Date.now() - new Date(value).getTime()) / 1000);
    if (seconds < 60) {
      return 'just now';
    }
    if (seconds < 3600) {
      return `${Math.floor(seconds / 60)} min ago`;
    }
    if (seconds < 86_400) {
      return `${Math.floor(seconds / 3600)} h ago`;
    }
    return `${Math.floor(seconds / 86_400)} d ago`;
  },
};
