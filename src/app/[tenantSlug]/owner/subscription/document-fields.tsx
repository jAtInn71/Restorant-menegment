"use client";

import { useState } from "react";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DOCUMENT_KINDS, DOCUMENT_LABELS, type DocumentKind } from "@/lib/platform";

export function DocumentFields() {
  const [kind, setKind] = useState<DocumentKind>("pan");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField label="Paper" htmlFor="kind">
        <Select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
          {DOCUMENT_KINDS.map((k) => (
            <option key={k} value={k}>
              {DOCUMENT_LABELS[k]}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="Number on it" htmlFor="number">
        <Input id="number" name="number" required maxLength={20} />
      </FormField>
      {kind === "fssai" && (
        <FormField label="Valid until" htmlFor="expiresOn">
          <Input id="expiresOn" name="expiresOn" type="date" required />
        </FormField>
      )}
      <FormField label="File (PDF, JPEG or PNG, up to 5 MB)" htmlFor="file">
        <Input id="file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" required className="pt-1.5" />
      </FormField>
    </div>
  );
}
