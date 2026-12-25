import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/auto-refresh";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { getLatestEmails } from "@/db/queries/emails";
import { getLatestMessages } from "@/db/queries/messages";
import { fillText } from "@/lib/message-texts";
import { formatDateTime } from "@/lib/format";
import { mailMode } from "@/lib/mail";

export const dynamic = "force-dynamic";

/** Mail that would have been sent, for working without a mail company. Does not exist on the live server. */
export default async function DevMailPage() {
  if (mailMode() !== "dev") notFound();
  const [mails, texts] = [await getLatestEmails(30), await getLatestMessages(20)];
  const withLinks = (text: string) =>
    text.split(/(https?:\/\/\S+)/).map((part, i) =>
      part.startsWith("http") ? (
        <a key={i} href={part} className="text-accent underline">
          {part}
        </a>
      ) : (
        part
      ),
    );
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-10">
      <AutoRefresh />
      <PageHeader title="Test mailbox" description="On your own computer no real mail or phone message is sent. It appears here instead." />
      <h2 className="font-semibold">Phone messages</h2>
      {texts.length === 0 && <EmptyState title="No messages yet" />}
      {texts.map((text) => (
        <article key={text.id} className="rounded-[var(--radius-md)] border border-slate-200 bg-white p-4 text-sm">
          <p className="text-xs text-slate-500">
            To {text.phone} · {formatDateTime(text.createdAt)} · {text.status}
          </p>
          <p className="mt-1 break-words">{text.params.length > 0 ? withLinks(fillText(text.kind, text.params)) : "(text removed)"}</p>
        </article>
      ))}
      <h2 className="font-semibold">Mail</h2>
      {mails.length === 0 && <EmptyState title="No mail yet" />}
      {mails.map((mail) => (
        <article key={mail.id} className="rounded-[var(--radius-md)] border border-slate-200 bg-white p-4 text-sm">
          <p className="text-xs text-slate-500">
            To {mail.to} · {formatDateTime(mail.createdAt)}
          </p>
          <h2 className="font-semibold">{mail.subject}</h2>
          <p className="mt-2 break-words whitespace-pre-wrap">
            {withLinks(mail.body)}
          </p>
        </article>
      ))}
    </main>
  );
}
