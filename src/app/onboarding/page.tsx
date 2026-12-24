import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { NewRestaurantForm } from "@/app/onboarding/new-restaurant-form";

export default async function OnboardingPage() {
  const session = await auth();
  if (!session?.user) redirect("/login?callbackUrl=/onboarding");

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Create your restaurant</CardTitle>
          <CardDescription>Set up your restaurant&apos;s page — you can invite managers later.</CardDescription>
        </CardHeader>
        <CardContent>
          <NewRestaurantForm />
        </CardContent>
      </Card>
    </div>
  );
}
