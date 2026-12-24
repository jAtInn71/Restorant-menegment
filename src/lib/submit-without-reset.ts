import { startTransition, type FormEvent } from "react";

/**
 * `<form action={fn}>` resets the form after every submit, even a rejected one:
 * typed values vanish and dropdowns silently jump back to their first option
 * while React state still holds the old choice. Use as `onSubmit` instead when
 * the form must keep what the user entered. useFormStatus does not see these
 * submits, so pass useActionState's pending flag to SubmitButton.
 */
export function submitWithoutReset(formAction: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  };
}
