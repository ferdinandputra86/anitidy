import { motion, type HTMLMotionProps } from 'framer-motion'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ')
}

export function Card({ className, children, ...rest }: HTMLMotionProps<'div'> & { children?: ReactNode }): React.JSX.Element {
  return (
    <motion.div className={cx('glass rounded-[22px]', className)} {...rest}>
      {children}
    </motion.div>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'soft' | 'danger' }

export function Button({ variant = 'soft', className, ...rest }: BtnProps): React.JSX.Element {
  const styles = {
    primary:
      'bg-accent text-white shadow-[0_8px_30px_-8px_var(--accent)] hover:brightness-110 active:brightness-95',
    soft: 'bg-surface-2 text-ink hover:bg-line',
    ghost: 'text-muted hover:text-ink hover:bg-surface-2',
    danger: 'bg-bad/15 text-bad hover:bg-bad/25'
  }[variant]
  return (
    <button
      className={cx(
        'no-drag inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        styles,
        className
      )}
      {...rest}
    />
  )
}

export function Badge({ tone = 'muted', children }: { tone?: 'muted' | 'ok' | 'warn' | 'bad' | 'accent'; children: ReactNode }): React.JSX.Element {
  const t = {
    muted: 'bg-surface-2 text-muted',
    ok: 'bg-ok/15 text-ok',
    warn: 'bg-warn/15 text-warn',
    bad: 'bg-bad/15 text-bad',
    accent: 'bg-accent/20 text-accent'
  }[tone]
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium', t)}>{children}</span>
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }): React.JSX.Element {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="no-drag flex w-full items-center justify-between gap-4 rounded-xl px-1 py-2 text-left"
    >
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted">{hint}</span>}
      </span>
      <span className={cx('relative h-6 w-11 shrink-0 rounded-full transition', checked ? 'bg-accent' : 'bg-surface-2')}>
        <span className={cx('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }): React.JSX.Element {
  return (
    <div className="no-drag inline-flex rounded-xl bg-surface-2 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx('rounded-lg px-3 py-1.5 text-sm transition', value === o.value ? 'bg-accent text-white shadow' : 'text-muted hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }): React.JSX.Element {
  return <div className={cx('shimmer rounded-xl', className)} />
}
