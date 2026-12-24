import { jsPDF } from "jspdf";
import { formatCurrency, formatDateTime } from "@/lib/format";

export type BillData = {
  tenantName: string;
  tenantAddress?: string | null;
  tenantPhone?: string | null;
  orderId: string;
  createdAt: string | Date;
  customerName: string;
  tableNumber?: string | null;
  orderType: string;
  items: { name: string; quantity: number; price: number }[];
  subtotal: number;
  tax: number;
  total: number;
  currency?: string;
};

/** Generates a real PDF bill and returns it as a Blob for client-side download. */
export function generateBillPdf(bill: BillData): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a5" });
  const currency = bill.currency ?? "INR";
  let y = 40;

  doc.setFontSize(16).setFont("helvetica", "bold");
  doc.text(bill.tenantName, 40, y);
  y += 20;

  doc.setFontSize(10).setFont("helvetica", "normal");
  if (bill.tenantAddress) {
    doc.text(bill.tenantAddress, 40, y);
    y += 14;
  }
  if (bill.tenantPhone) {
    doc.text(`Phone: ${bill.tenantPhone}`, 40, y);
    y += 14;
  }

  y += 10;
  doc.line(40, y, 300, y);
  y += 20;

  doc.text(`Order #${bill.orderId.slice(0, 8).toUpperCase()}`, 40, y);
  doc.text(formatDateTime(bill.createdAt), 200, y);
  y += 16;
  doc.text(`Customer: ${bill.customerName}`, 40, y);
  y += 16;
  doc.text(`${bill.orderType === "dine_in" ? "Dine-in" : "Takeaway"}${bill.tableNumber ? ` • Table ${bill.tableNumber}` : ""}`, 40, y);
  y += 20;

  doc.line(40, y, 300, y);
  y += 18;

  doc.setFont("helvetica", "bold");
  doc.text("Item", 40, y);
  doc.text("Qty", 200, y);
  doc.text("Amount", 240, y);
  doc.setFont("helvetica", "normal");
  y += 14;

  for (const item of bill.items) {
    doc.text(item.name, 40, y, { maxWidth: 150 });
    doc.text(String(item.quantity), 200, y);
    doc.text(formatCurrency(item.price * item.quantity, currency), 240, y);
    y += 16;
  }

  y += 6;
  doc.line(40, y, 300, y);
  y += 18;

  doc.text("Subtotal", 40, y);
  doc.text(formatCurrency(bill.subtotal, currency), 240, y);
  y += 16;
  doc.text("Tax", 40, y);
  doc.text(formatCurrency(bill.tax, currency), 240, y);
  y += 16;

  doc.setFont("helvetica", "bold");
  doc.text("Total", 40, y);
  doc.text(formatCurrency(bill.total, currency), 240, y);
  y += 26;

  doc.setFont("helvetica", "italic").setFontSize(9);
  doc.text("Thank you for your order!", 40, y);

  return doc.output("blob");
}

export function downloadBillPdf(bill: BillData, filename = `bill-${bill.orderId.slice(0, 8)}.pdf`) {
  const blob = generateBillPdf(bill);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
