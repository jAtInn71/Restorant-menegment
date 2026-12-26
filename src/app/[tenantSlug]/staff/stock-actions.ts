"use server";

import { redirect } from "next/navigation";
import {
  cancelTransfer,
  makeBatch,
  receiveTransfer,
  saveBatchRecipe,
  sendTransfer,
  undoBatch,
} from "@/db/queries/central-kitchen";
import { saveMaterial, saveStockLevels } from "@/db/queries/materials";
import {
  approvePurchaseOrder,
  endPurchaseOrder,
  markPurchaseOrderSent,
  receiveGoods,
  savePurchaseOrder,
  saveSupplier,
  undoReceipt,
} from "@/db/queries/purchases";
import { saveRecipe, type RecipeKind } from "@/db/queries/recipes";
import { recordWaste, setOpeningStock, undoWaste } from "@/db/queries/stock";
import { decideStockCount, submitStockCount } from "@/db/queries/stock-counts";
import type { FormActionState } from "@/lib/action-state";
import { perform, submit } from "@/lib/staff-action";
import {
  batchRecipeSchema,
  batchSchema,
  flattenZodErrors,
  materialSchema,
  openingStockSchema,
  purchaseOrderSchema,
  reasonFormSchema,
  receiptSchema,
  receiveTransferSchema,
  recipeSchema,
  stockCountSchema,
  stockLevelsSchema,
  supplierSchema,
  transferSchema,
  wasteSchema,
} from "@/lib/validation";

type Prev = FormActionState;

// ============ Materials ============

export async function saveMaterialAction(slug: string, outletId: string, materialId: string | null, _: Prev, form: FormData) {
  let id = "";
  const result = await submit(slug, "manageStock", outletId, materialSchema, form, async ({ actor }, { packs, ...data }) => {
    id = (await saveMaterial(actor, materialId, data, packs)).id;
  });
  if (result?.ok && !materialId) redirect(`/${slug}/staff/stock/${id}`);
  return result;
}

export async function stockLevelsAction(slug: string, outletId: string, materialId: string, _: Prev, form: FormData) {
  return submit(slug, "manageStock", outletId, stockLevelsSchema, form, ({ actor }, data) =>
    saveStockLevels(actor, materialId, data),
  );
}

export async function openingStockAction(slug: string, outletId: string, materialId: string, _: Prev, form: FormData) {
  return submit(slug, "manageStock", outletId, openingStockSchema, form, ({ actor }, data) =>
    setOpeningStock(actor, materialId, data.quantity, data.unitCost),
  );
}

export async function saveRecipeAction(
  slug: string,
  outletId: string,
  kind: RecipeKind,
  targetId: string,
  _: Prev,
  form: FormData,
) {
  return submit(slug, "recipes", outletId, recipeSchema, form, ({ actor }, data) =>
    saveRecipe(actor, kind, targetId, data.lines),
  );
}

// ============ Central kitchen ============

export async function saveBatchRecipeAction(slug: string, outletId: string, materialId: string, _: Prev, form: FormData) {
  const result = await submit(slug, "recipes", outletId, batchRecipeSchema, form, ({ actor }, data) => saveBatchRecipe(actor, materialId, data));
  if (result?.ok) redirect(`/${slug}/staff/batches`);
  return result;
}

export async function removeBatchRecipeAction(slug: string, outletId: string, materialId: string): Promise<FormActionState> {
  const result = await perform(slug, "recipes", outletId, ({ actor }) => saveBatchRecipe(actor, materialId, null));
  if (result?.ok) redirect(`/${slug}/staff/batches`);
  return result;
}

export async function makeBatchAction(slug: string, outletId: string, materialId: string, _: Prev, form: FormData) {
  return submit(slug, "makeBatches", outletId, batchSchema, form, ({ actor }, data) => makeBatch(actor, { ...data, materialId }));
}

export async function undoBatchAction(slug: string, outletId: string, batchId: string): Promise<FormActionState> {
  return perform(slug, "approveStock", outletId, ({ actor }) => undoBatch(actor, batchId));
}

export async function sendTransferAction(slug: string, outletId: string, _: Prev, form: FormData) {
  let id = "";
  const result = await submit(slug, "manageStock", outletId, transferSchema, form, async ({ tenant, actor }, data) => {
    id = (await sendTransfer(tenant.timezone, actor, data)).id;
  });
  if (result?.ok) redirect(`/${slug}/staff/transfers/${id}`);
  return result;
}

export async function receiveTransferAction(slug: string, outletId: string, transferId: string, _: Prev, form: FormData): Promise<FormActionState> {
  const quantities = form.getAll("quantity");
  const parsed = receiveTransferSchema.safeParse(form.getAll("materialId").map((materialId, i) => ({ materialId, quantity: quantities[i] })));
  if (!parsed.success) return { fieldErrors: flattenZodErrors(parsed.error) };
  return perform(slug, "manageStock", outletId, ({ actor }) => receiveTransfer(actor, transferId, parsed.data));
}

export async function cancelTransferAction(slug: string, outletId: string, transferId: string): Promise<FormActionState> {
  return perform(slug, "manageStock", outletId, ({ actor }) => cancelTransfer(actor, transferId));
}

// ============ Suppliers and purchases ============

export async function saveSupplierAction(slug: string, outletId: string, supplierId: string | null, _: Prev, form: FormData) {
  let id = "";
  const result = await submit(slug, "manageStock", outletId, supplierSchema, form, async ({ actor }, { prices, ...data }) => {
    id = (await saveSupplier(actor, supplierId, data, prices)).id;
  });
  if (result?.ok && !supplierId) redirect(`/${slug}/staff/suppliers/${id}`);
  return result;
}

export async function savePurchaseOrderAction(slug: string, outletId: string, orderId: string | null, _: Prev, form: FormData) {
  let id = "";
  const result = await submit(slug, "manageStock", outletId, purchaseOrderSchema, form, async ({ tenant, actor }, data) => {
    id = (await savePurchaseOrder(tenant.timezone, actor, orderId, data)).id;
  });
  if (result?.ok) redirect(`/${slug}/staff/purchases/orders/${id}`);
  return result;
}

export async function approvePurchaseOrderAction(slug: string, outletId: string, orderId: string): Promise<FormActionState> {
  return perform(slug, "approveStock", outletId, ({ tenant, role, actor }) =>
    approvePurchaseOrder(actor, orderId, role === "owner" ? undefined : Number(tenant.managerPurchaseLimit)),
  );
}

export async function sendPurchaseOrderAction(slug: string, outletId: string, orderId: string): Promise<FormActionState> {
  return perform(slug, "manageStock", outletId, ({ actor }) => markPurchaseOrderSent(actor, orderId));
}

export async function endPurchaseOrderAction(slug: string, outletId: string, orderId: string, _: Prev, form: FormData) {
  return submit(slug, "manageStock", outletId, reasonFormSchema, form, ({ actor }, data) =>
    endPurchaseOrder(actor, orderId, data.reason),
  );
}

export async function receiveGoodsAction(
  slug: string,
  outletId: string,
  purchaseOrderId: string | null,
  deliveryId: string | null,
  _: Prev,
  form: FormData,
) {
  let id = "";
  const result = await submit(slug, "manageStock", outletId, receiptSchema, form, async ({ tenant, actor }, data) => {
    const receipt = await receiveGoods(tenant.timezone, actor, {
      ...data,
      purchaseOrderId: purchaseOrderId ?? undefined,
      deliveryId: deliveryId ?? undefined,
    });
    id = receipt.id;
  });
  if (result?.ok) redirect(`/${slug}/staff/purchases/receipts/${id}`);
  return result;
}

export async function undoReceiptAction(slug: string, outletId: string, receiptId: string, _: Prev, form: FormData) {
  return submit(slug, "approveStock", outletId, reasonFormSchema, form, ({ actor }, data) =>
    undoReceipt(actor, receiptId, data.reason),
  );
}

// ============ Waste and stock counts ============

export async function recordWasteAction(slug: string, outletId: string, _: Prev, form: FormData) {
  return submit(slug, "recordWaste", outletId, wasteSchema, form, ({ actor }, { target, ...data }) => {
    const [kind, id] = target.split(":");
    return recordWaste(actor, {
      ...data,
      target: kind === "material" ? { materialId: id } : kind === "size" ? { variantId: id } : { menuItemId: id },
    });
  });
}

export async function undoWasteAction(slug: string, outletId: string, wasteId: string): Promise<FormActionState> {
  return perform(slug, "approveStock", outletId, ({ actor }) => undoWaste(actor, wasteId));
}

export async function submitCountAction(slug: string, outletId: string, _: Prev, form: FormData) {
  let id = "";
  const result = await submit(slug, "manageStock", outletId, stockCountSchema, form, async ({ actor }, data) => {
    id = (await submitStockCount(actor, data.lines, data.note)).id;
  });
  if (result?.ok) redirect(`/${slug}/staff/counts/${id}`);
  return result;
}

export async function decideCountAction(
  slug: string,
  outletId: string,
  countId: string,
  approve: boolean,
): Promise<FormActionState> {
  return perform(slug, "approveStock", outletId, ({ actor }) => decideStockCount(actor, countId, approve === true));
}
