import { cookies } from "next/headers";
import { isLanguage, LANGUAGE_COOKIE, translator } from "@/lib/i18n";

/** The guest's language, for server components. Client components use useText(). */
export async function getText() {
  const wanted = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  return translator(isLanguage(wanted) ? wanted : "en");
}
