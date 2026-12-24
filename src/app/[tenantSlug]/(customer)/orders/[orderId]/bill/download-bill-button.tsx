"use client";

import { Button } from "@/components/ui/button";
import { downloadBillPdf, type BillData } from "@/lib/pdf";

export function DownloadBillButton({ bill }: { bill: BillData }) {
  return (
    <Button type="button" onClick={() => downloadBillPdf(bill)}>
      Download PDF
    </Button>
  );
}
