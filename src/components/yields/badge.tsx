/** An attention mark: something to look at, neither good nor bad. */
export function Badge({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <span
      title={title}
      className="inline-block whitespace-nowrap rounded bg-ge-attention-bg px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ge-attention"
    >
      {children}
    </span>
  )
}
