import { Badge } from "@/components/ui/badge";
import { getOrderStatusInfo } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, className }: { status?: string | null; className?: string }) {
  const info = getOrderStatusInfo(status);
  return <Badge className={cn(info.color, className)}>{info.text}</Badge>;
}
