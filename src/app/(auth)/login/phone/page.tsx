import Link from "next/link";
import { notFound } from "next/navigation";
import { PhoneLoginForm } from "@/app/(auth)/login/phone/phone-login-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { channelFor } from "@/lib/messaging";

export default async function PhoneLoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl } = await searchParams;
  const channel = channelFor("login_code");
  if (!channel) notFound();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Log in with your phone</CardTitle>
        <CardDescription>For guests. No password needed: we send a code to your phone.</CardDescription>
      </CardHeader>
      <CardContent>
        <PhoneLoginForm callbackUrl={callbackUrl} />
        {channel === "test" && (
          <p className="mt-4 rounded-[var(--radius-md)] bg-amber-50 p-3 text-sm text-amber-900">
            Test mode: nothing is sent. The code appears in the{" "}
            <Link href="/dev/mail" target="_blank" className="font-medium underline">
              test mailbox
            </Link>
            .
          </p>
        )}
        <p className="mt-4 text-center text-sm text-slate-500">
          Working at a restaurant?{" "}
          <Link href={callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login"} className="font-medium text-accent">
            Log in with email
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
