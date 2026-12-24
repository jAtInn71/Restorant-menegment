import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { SignupForm } from "@/app/(auth)/signup/signup-form";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { callbackUrl } = await searchParams;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign up</CardTitle>
        <CardDescription>Free to try. No card needed.</CardDescription>
      </CardHeader>
      <CardContent>
        <SignupForm callbackUrl={callbackUrl} />
        <p className="mt-4 text-center text-sm text-slate-500">
          Already have an account?{" "}
          <Link href={callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login"} className="font-medium text-accent">
            Log in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}
