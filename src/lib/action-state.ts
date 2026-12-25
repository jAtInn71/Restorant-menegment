/** Shared return shape for Server Actions driving a useActionState form. */
export type FormActionState = { error?: string; fieldErrors?: Record<string, string>; ok?: boolean } | undefined;
/** For forms that make a one-time link: the path to show, only once. */
export type LinkState = (NonNullable<FormActionState> & { path?: string }) | undefined;
