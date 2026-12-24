import { logoutAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export function LogoutButton({ className }: { className?: string }) {
  return (
    <form action={logoutAction}>
      <SubmitButton variant="ghost" size="sm" className={className}>
        Log out
      </SubmitButton>
    </form>
  );
}
