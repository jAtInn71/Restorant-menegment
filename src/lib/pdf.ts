import { jsPDF } from "jspdf";
import type { BillDocument } from "@/lib/bill-document";

// jsPDF's built-in fonts have no rupee glyph and print a wrong character instead.
const printable = (text: string) => text.replaceAll("₹", "Rs. ").replaceAll("·", "-");

const LEFT = 40;
const RIGHT = 380;
const BOTTOM = 555;

/** Generates a real PDF bill and returns it as a Blob for client-side download. */
export function generateBillPdf(bill: BillDocument): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a5" });
  let y = 40;

  /** Writes left text (wrapped) and an optional right-aligned value, starting a new page when full. */
  function row(left: string, right?: string, middle?: string) {
    const wrapped: string[] = doc.splitTextToSize(printable(left), right ? 220 : RIGHT - LEFT);
    if (y + wrapped.length * 13 > BOTTOM) {
      doc.addPage();
      y = 40;
    }
    doc.text(wrapped, LEFT, y);
    if (middle) doc.text(middle, 290, y, { align: "right" });
    if (right) doc.text(printable(right), RIGHT, y, { align: "right" });
    y += wrapped.length * 13 + 2;
  }
  function rule() {
    doc.line(LEFT, y - 6, RIGHT, y - 6);
    y += 8;
  }

  doc.setFont("helvetica", "bold").setFontSize(16);
  row(bill.name);
  y += 4;
  doc.setFont("helvetica", "normal").setFontSize(10);
  bill.header.forEach((line) => row(line));
  y += 6;
  doc.setFont("helvetica", "bold");
  row(bill.title);
  if (bill.notice) row(bill.notice);
  doc.setFont("helvetica", "normal");
  bill.meta.forEach((line) => row(line));
  y += 4;
  rule();

  doc.setFont("helvetica", "bold");
  row("Item", "Amount", "Qty");
  doc.setFont("helvetica", "normal");
  for (const line of bill.lines) {
    row(line.name, line.amount, String(line.quantity));
    doc.setFontSize(8);
    line.details.forEach((detail) => row(detail));
    doc.setFontSize(10);
  }
  y += 4;
  rule();

  bill.rows.forEach((r) => row(r.label, r.value));
  doc.setFont("helvetica", "bold");
  row("Total", bill.total);
  doc.setFont("helvetica", "normal");
  bill.payments.forEach((r) => row(r.label, r.value));
  y += 12;
  doc.setFont("helvetica", "italic").setFontSize(9);
  row(bill.footer);

  return doc.output("blob");
}

export function downloadBillPdf(bill: BillDocument) {
  const url = URL.createObjectURL(generateBillPdf(bill));
  const link = document.createElement("a");
  link.href = url;
  link.download = bill.fileName;
  link.click();
  URL.revokeObjectURL(url);
}
