import { useState, type HTMLAttributes } from 'react';
import { Check, Copy } from 'lucide-react';
import { clsx } from 'clsx';
import { extractText } from '../lib/markdownUtils';

export function CodeBlock({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    await navigator.clipboard.writeText(extractText(children).replace(/\n$/, ''));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="relative group" {...props}>
      <button
        type="button"
        onClick={copyCode}
        className="absolute right-2 top-2 p-1.5 rounded-md diagram-button no-print"
        aria-label={copied ? 'Code copied' : 'Copy code'}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
      <pre><code className={clsx(className, 'block')}>{children}</code></pre>
    </div>
  );
}
