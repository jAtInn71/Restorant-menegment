import { Badge } from "@/components/ui/badge";
import { getOrderStatusInfo } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, className, say = (text) => text }: { status?: string | null; className?: string; say?: (text: string) => string }) {
  const info = getOrderStatusInfo(status);
  return <Badge className={cn("gap-1.5 before:h-1.5 before:w-1.5 before:rounded-full before:bg-current", info.color, className)}>{say(info.text)}</Badge>;
}
