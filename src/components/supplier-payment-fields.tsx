import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { businessDate } from "@/db/tx";
import { SUPPLIER_PAYMENT_LABELS, SUPPLIER_PAYMENT_METHODS, SUPPLIER_TIME_ZONE } from "@/lib/supplier";

export function PaymentFields() {
  const today = businessDate(SUPPLIER_TIME_ZONE);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Amount in ₹" htmlFor="amount">
        <Input id="amount" name="amount" inputMode="decimal" required />
      </FormField>
      <FormField label="Paid by" htmlFor="method">
        <Select id="method" name="method" defaultValue="bank">
          {SUPPLIER_PAYMENT_METHODS.map((method) => (
            <option key={method} value={method}>
              {SUPPLIER_PAYMENT_LABELS[method]}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="Paid on" htmlFor="paidOn">
        <Input id="paidOn" name="paidOn" type="date" defaultValue={today} max={today} required />
      </FormField>
      <FormField label="Reference or cheque number (optional)" htmlFor="reference">
        <Input id="reference" name="reference" />
      </FormField>
    </div>
  );
}
