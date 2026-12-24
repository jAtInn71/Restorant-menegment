/** Shared return shape for Server Actions driving a useActionState form. */
export type FormActionState = { error?: string; fieldErrors?: Record<string, string>; ok?: boolean } | undefined;
