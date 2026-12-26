import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChefHat } from "@/components/layout/chef-hat";
import paneer from "@/db/demo-photos/paneer-tikka.jpg";
import { getPlatformSettings } from "@/db/queries/platform";

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const { productName } = await getPlatformSettings();
  return (
    <div className="grid min-h-screen flex-1 bg-cream lg:grid-cols-2">
      <div className="relative isolate hidden flex-col justify-end overflow-hidden p-12 text-white lg:flex">
        <Image src={paneer} alt="" fill sizes="50vw" placeholder="blur" className="-z-20 object-cover" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#14100c] via-[#14100c]/55 to-[#14100c]/10" />
        <p className="font-display max-w-md text-5xl leading-tight font-semibold">
          Run your restaurant <em className="text-marigold">smarter</em>
        </p>
        <p className="mt-3 max-w-sm text-white/85">Orders, kitchen, bills and stock in one place.</p>
      </div>
      <div className="flex flex-col items-center justify-center gap-8 px-4 py-10">
        <Link href="/" className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <ChefHat className="h-8 w-8 text-[#a86a12]" />
          {productName}
        </Link>
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
