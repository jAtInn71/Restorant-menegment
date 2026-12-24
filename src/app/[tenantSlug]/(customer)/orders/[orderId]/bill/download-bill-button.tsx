"use client";

import { Button } from "@/components/ui/button";
import type { BillDocument } from "@/lib/bill-document";
import { downloadBillPdf } from "@/lib/pdf";

export function DownloadBillButton({ bill }: { bill: BillDocument }) {
  return (
    <Button type="button" onClick={() => downloadBillPdf(bill)}>
      Download PDF
    </Button>
  );
}
