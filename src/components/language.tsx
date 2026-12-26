"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { translator, type Language } from "@/lib/i18n";

const LanguageContext = createContext<Language>("en");

export const LanguageProvider = ({ language, children }: { language: Language; children: ReactNode }) => (
  <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>
);

/** Outside of the guest pages this is always English. */
export function useText() {
  const language = useContext(LanguageContext);
  return useMemo(() => translator(language), [language]);
}
