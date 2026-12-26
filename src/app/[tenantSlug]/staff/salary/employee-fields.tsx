import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Employee } from "@/db/queries/attendance";
import { PAY_LABELS, PAY_TYPES } from "@/lib/payroll";

export function EmployeeFields({ person, logins, today }: { person?: Employee; logins: { id: string; name: string }[]; today: string }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Name" htmlFor="name">
          <Input id="name" name="name" defaultValue={person?.name} required />
        </FormField>
        <FormField label="Phone (optional)" htmlFor="phone">
          <Input id="phone" name="phone" inputMode="tel" defaultValue={person?.phone ?? ""} />
        </FormField>
        <FormField label="Job (optional)" htmlFor="job">
          <Input id="job" name="job" placeholder="Cook" defaultValue={person?.job ?? ""} />
        </FormField>
        <FormField label="Login (lets them clock in alone)" htmlFor="userId">
          <Select id="userId" name="userId" defaultValue={person?.userId ?? ""}>
            <option value="">No login</option>
            {logins.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Pay (₹)" htmlFor="payRate">
          <Input id="payRate" name="payRate" inputMode="decimal" defaultValue={person ? Number(person.payRate) : undefined} required />
        </FormField>
        <FormField label="Paid" htmlFor="payType">
          <Select id="payType" name="payType" defaultValue={person?.payType ?? "month"}>
            {PAY_TYPES.map((t) => (
              <option key={t} value={t}>
                {PAY_LABELS[t]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="First working day" htmlFor="joinedOn">
          <Input id="joinedOn" name="joinedOn" type="date" defaultValue={person?.joinedOn ?? today} required />
        </FormField>
        <FormField label="Last working day (when leaving)" htmlFor="leftOn">
          <Input id="leftOn" name="leftOn" type="date" defaultValue={person?.leftOn ?? ""} />
        </FormField>
      </div>
      <p className="text-xs text-slate-500">
        New pay counts for every month that is not paid yet, also for days already worked. Pay the old month first, then change it.
      </p>
    </>
  );
}
