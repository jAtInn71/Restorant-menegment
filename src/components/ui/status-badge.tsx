import { Badge } from "@/components/ui/badge";
import { getOrderStatusInfo } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, className, say = (text) => text }: { status?: string | null; className?: string; say?: (text: string) => string }) {
  const info = getOrderStatusInfo(status);
  return <Badge className={cn(info.color, className)}>{say(info.text)}</Badge>;
}
