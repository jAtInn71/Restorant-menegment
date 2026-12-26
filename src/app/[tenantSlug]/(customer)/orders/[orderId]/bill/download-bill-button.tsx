"use client";

import { useText } from "@/components/language";
import { Button } from "@/components/ui/button";
import type { BillDocument } from "@/lib/bill-document";
import { downloadBillPdf } from "@/lib/pdf";

export function DownloadBillButton({ bill }: { bill: BillDocument }) {
  const { t } = useText();
  return (
    <Button type="button" onClick={() => downloadBillPdf(bill)}>
      {t("Download PDF")}
    </Button>
  );
}
