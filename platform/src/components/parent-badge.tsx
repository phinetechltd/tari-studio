import Image from "next/image";

import { PARENT_LOGO, PARENT_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * "A Tari Africa product" with the Tari Africa logo. The logo is green on transparent, so it sits
 * on a cream plate to stay readable in both themes (like the operator's wordmark in the footer).
 */
export function ParentBadge({ height = 22, label = true, className }: { height?: number; label?: boolean; className?: string }) {
  const width = Math.round((PARENT_LOGO.width / PARENT_LOGO.height) * height);
  return (
    <span className={cn("inline-flex items-center gap-2 text-xs text-muted", className)}>
      {label ? <span>A {PARENT_NAME} product</span> : null}
      <span className="inline-flex rounded-lg bg-[#fbf3e4] px-2.5 py-1 shadow-sm">
        <Image src={PARENT_LOGO.src} alt={PARENT_NAME} width={width} height={height} unoptimized style={{ height, width: "auto" }} />
      </span>
    </span>
  );
}
