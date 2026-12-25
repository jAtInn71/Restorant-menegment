import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { channelFor } from "@/lib/messaging";
import { LoginForm } from "@/app/(auth)/login/login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Log in</CardTitle>
        <CardDescription>Welcome back — sign in to continue.</CardDescription>
      </CardHeader>
      <CardContent>
        <LoginForm callbackUrl={callbackUrl} />
        {channelFor("login_code") && (
          <p className="mt-4 text-center text-sm text-slate-500">
            Ordering food?{" "}
            <Link href={callbackUrl ? `/login/phone?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login/phone"} className="font-medium text-accent">
              Log in with a phone code
            </Link>
          </p>
        )}
        <p className="mt-4 text-center text-sm text-slate-500">
          No account?{" "}
          <Link href={callbackUrl ? `/signup?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/signup"} className="font-medium text-accent">
            Sign up
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
