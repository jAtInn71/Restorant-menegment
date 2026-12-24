import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export const pageFrom = (value: string | undefined) => Math.max(1, Math.min(100_000, Number.parseInt(value ?? "1", 10) || 1));

/** Links to the pages before and after, keeping the filters. */
export function Pager({ path, page, size, total, query }: { path: string; page: number; size: number; total: number; query: Record<string, string | undefined> }) {
  const last = Math.max(1, Math.ceil(total / size));
  const href = (n: number) => {
    const search = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]));
    search.set("page", String(n));
    return `${path}?${search}`;
  };
  return (
    <nav aria-label="Pages" className="flex items-center gap-3 text-sm text-slate-600">
      {page > 1 && (
        <Link href={href(page - 1)} className={buttonVariants("outline", "sm")}>
          Newer
        </Link>
      )}
      <span>
        {total} found{last > 1 && `, page ${page} of ${last}`}
      </span>
      {page < last && (
        <Link href={href(page + 1)} className={buttonVariants("outline", "sm")}>
          Older
        </Link>
      )}
    </nav>
  );
}
