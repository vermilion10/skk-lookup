export function RawJson({ value, label = "Raw reply" }: { value: unknown; label?: string }) {
  return (
    <details className="group text-sm">
      <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">{label}</summary>
      <pre className="mt-2 max-h-96 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}
