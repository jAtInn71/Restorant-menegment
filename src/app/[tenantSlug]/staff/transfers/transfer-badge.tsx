import { Badge } from "@/components/ui/badge";

const STATES = {
  sent: { label: "On the way", className: "bg-amber-100 text-amber-800" },
  received: { label: "Received", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "Cancelled", className: "bg-slate-100 text-slate-600" },
};
export const TransferBadge = ({ status }: { status: keyof typeof STATES }) => (
  <Badge className={STATES[status].className}>{STATES[status].label}</Badge>
);
