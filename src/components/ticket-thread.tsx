import { Badge } from "@/components/ui/badge";
import type { getTicket } from "@/db/queries/support";
import { formatDateTime } from "@/lib/format";

type Ticket = NonNullable<Awaited<ReturnType<typeof getTicket>>>;

export function TicketStatus({ ticket, forPlatform = false }: { ticket: Ticket["ticket"]; forPlatform?: boolean }) {
  if (ticket.status === "closed") return <Badge className="bg-slate-200 text-slate-700">Closed</Badge>;
  const myTurn = (ticket.status === "waiting_us") === forPlatform;
  return (
    <Badge className={myTurn ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-800"}>
      {myTurn ? "Your answer is needed" : forPlatform ? "Waiting for them" : "Waiting for us"}
    </Badge>
  );
}

export function TicketThread({ messages, usName }: { messages: Ticket["messages"]; usName: string }) {
  return (
    <ol className="flex flex-col gap-3">
      {messages.map(({ message, authorName }) => (
        <li
          key={message.id}
          className={`max-w-xl rounded-[var(--radius-md)] border border-slate-200 p-3 text-sm ${message.fromPlatform ? "bg-blue-50" : "bg-white"}`}
        >
          <p className="text-xs text-slate-500">
            {message.fromPlatform ? usName : (authorName ?? "Deleted account")} · {formatDateTime(message.createdAt)}
          </p>
          <p className="mt-1 break-words whitespace-pre-wrap">{message.body}</p>
        </li>
      ))}
    </ol>
  );
}
