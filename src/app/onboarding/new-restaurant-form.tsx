"use client";

import { useState } from "react";
import { createTenantAction } from "@/app/onboarding/actions";
import { ActionForm } from "@/components/ui/action-form";
import { FormField } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { STATE_LIST } from "@/lib/states";

const toAddress = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

export function NewRestaurantForm({ plans, chosen }: { plans: { id: string; label: string }[]; chosen?: string }) {
  const [name, setName] = useState("");
  // Follows the name until it is changed by hand.
  const [ownSlug, setOwnSlug] = useState<string>();

  return (
    <ActionForm action={createTenantAction} submit="Start free trial">
      <FormField label="Restaurant name" htmlFor="name">
        <Input id="name" name="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
      </FormField>
      <FormField label="Web address" htmlFor="slug">
        <Input
          id="slug"
          name="slug"
          value={ownSlug ?? toAddress(name)}
          onChange={(e) => setOwnSlug(e.target.value)}
          placeholder="my-restaurant"
          required
        />
        <p className="mt-1 text-xs text-slate-500">Your guests see this in the address of your menu. It cannot be changed later.</p>
      </FormField>
      <FormField label="Phone" htmlFor="phone">
        <Input id="phone" name="phone" inputMode="tel" placeholder="9876543210" required />
      </FormField>
      <FormField label="State" htmlFor="state">
        <Select id="state" name="state" defaultValue="" required>
          <option value="" disabled>
            Choose
          </option>
          {STATE_LIST.map(([code, state]) => (
            <option key={code} value={code}>
              {state}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="Plan to try" htmlFor="planId">
        <Select id="planId" name="planId" defaultValue={chosen ?? plans[0]?.id}>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.label}
            </option>
          ))}
        </Select>
        <p className="mt-1 text-xs text-slate-500">You can change it at any time. You pay nothing now.</p>
      </FormField>
    </ActionForm>
  );
}
