import type { ReactNode } from "react";
import Image from "next/image";
import table from "@/assets/table.jpg";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen flex-1 lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <Image src={table} alt="" fill sizes="50vw" placeholder="blur" className="object-cover" />
      </div>
      <div className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
