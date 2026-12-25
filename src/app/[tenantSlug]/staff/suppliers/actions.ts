"use server";

import { requireLimit } from "@/db/queries/rate-limit";
import { endConnectionByRestaurant, inviteSupplier, saveProductLinks } from "@/db/queries/supplier-connections";
import { reportPayment } from "@/db/queries/supplier-money";
import { agreeToOffer } from "@/db/queries/supplier-orders";
import type { FormActionState, LinkState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { perform, submit } from "@/lib/staff-action";
import { isUuid } from "@/lib/utils";
import { flattenZodErrors, productLinksSchema, rowsFrom, supplierInviteSchema, supplierPaymentSchema } from "@/lib/validation";

type Prev = FormActionState;
const real = (id: string) => {
  if (!isUuid(id)) throw new AppError("This was not found. Load the page again");
};

export async function inviteSupplierAction(slug: string, outletId: string, supplierId: string, _: LinkState, form: FormData): Promise<LinkState> {
  let token = "";
  const result = await submit(slug, "approveStock", outletId, supplierInviteSchema, form, async ({ actor }, { email }) => {
    real(supplierId);
    await requireLimit(`supplier-invite:${actor.tenantId}`, 50, 24 * 60);
    token = await inviteSupplier(actor, supplierId, email);
  });
  return result?.ok ? { ...result, path: `/supplier/join/${token}` } : result;
}

export async function endSupplierConnectionAction(slug: string, outletId: string, connectionId: string): Promise<FormActionState> {
  return perform(slug, "approveStock", outletId, ({ actor }) => {
    real(connectionId);
    return endConnectionByRestaurant(actor, connectionId);
  });
}

export async function saveProductLinksAction(slug: string, outletId: string, supplierId: string, _: Prev, form: FormData): Promise<FormActionState> {
  const parsed = productLinksSchema.safeParse({ links: rowsFrom(form, ["material"]) });
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return perform(slug, "manageStock", outletId, ({ actor }) => {
    real(supplierId);
    return saveProductLinks(actor, supplierId, parsed.data.links.map((l) => ({ productId: l.id, materialId: l.material })));
  });
}

export async function agreeToOfferAction(slug: string, outletId: string, orderId: string, answeredAt: string): Promise<FormActionState> {
  return perform(slug, "manageStock", outletId, ({ actor, role, tenant }) => {
    real(orderId);
    const limit = role === "owner" ? undefined : can(role, "approveStock") ? Number(tenant.managerPurchaseLimit) : 0;
    return agreeToOffer(actor, orderId, answeredAt, limit);
  });
}

export async function reportPaymentAction(slug: string, outletId: string, connectionId: string, _: Prev, form: FormData) {
  return submit(slug, "paySuppliers", outletId, supplierPaymentSchema, form, ({ actor }, data) => {
    real(connectionId);
    return reportPayment(actor, connectionId, data);
  });
}
