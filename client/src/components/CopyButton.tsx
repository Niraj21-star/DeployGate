import { useState } from "react";
import { Check, Copy } from "lucide-react";

interface CopyButtonProps {
  value: string;
  label?: string;
  displayText?: string;
  className?: string;
  mono?: boolean;
}

export function CopyButton({
  value,
  label = "Copy",
  displayText,
  className = "",
  mono = false,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Fallback for restricted clipboard contexts
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "true");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={copied ? "Copied" : `Copy full value: ${value}`}
      className={`inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-cyan-500 hover:text-cyan-800 ${mono ? "font-mono" : ""} ${className}`}
    >
      {displayText ? <span>{displayText}</span> : <span>{copied ? "Copied" : label}</span>}
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-cyan-700" />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 text-slate-500" />
      )}
    </button>
  );
}
