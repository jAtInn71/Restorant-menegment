import { logoutAction } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";

export function LogoutButton({ className, label = "Log out" }: { className?: string; label?: string }) {
  return (
    <form action={logoutAction}>
      <SubmitButton variant="ghost" size="sm" className={className}>
        {label}
      </SubmitButton>
    </form>
  );
}
