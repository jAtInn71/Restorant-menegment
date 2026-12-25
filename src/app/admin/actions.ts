"use server";

import { change, changeWith } from "@/app/admin/run";
import {
  addAnnouncement,
  endAnnouncement,
  endUserLogins,
  noteResetSent,
  resetUserTwoStep,
  savePlan,
  saveSettings,
  setPlatformRole,
  setUserDisabled,
  updateLead,
} from "@/db/queries/admin";
import { clearError, settleWebhookProblem } from "@/db/queries/health";
import { logPlatform } from "@/db/queries/platform";
import { setOrganizationSuspended } from "@/db/queries/supplier-organizations";
import { closeTicket, replyToTicket } from "@/db/queries/support";
import { getUser, sendPasswordReset } from "@/db/queries/users";
import { db } from "@/db";
import type { FormActionState } from "@/lib/action-state";
import { AppError } from "@/lib/errors";
import {
  announcementSchema,
  leadUpdateSchema,
  percentToRate,
  planSchema,
  platformRoleSchema,
  platformSettingsSchema,
  reasonFormSchema,
  replySchema,
} from "@/lib/validation";

const all = (formData: FormData) => Object.fromEntries(formData);

export const savePlanAction = async (planId: string | null, _prev: FormActionState, formData: FormData) =>
  changeWith("billing", planId ? [planId] : [], planSchema, { ...all(formData), modules: formData.getAll("modules") }, (me, data) =>
    savePlan(me, planId, data),
  );

export const saveSettingsAction = async (_prev: FormActionState, formData: FormData) =>
  changeWith("manage", [], platformSettingsSchema, all(formData), (me, { gstPercent, ...data }) =>
    saveSettings(me, { ...data, gstRate: percentToRate(gstPercent) }),
  );

export const updateLeadAction = async (leadId: string, _prev: FormActionState, formData: FormData) =>
  changeWith("sell", [leadId], leadUpdateSchema, all(formData), (me, data) => updateLead(me, leadId, data));

export const announceAction = async (_prev: FormActionState, formData: FormData) =>
  changeWith("manage", [], announcementSchema, all(formData), (me, { message, days }) => addAnnouncement(me, message, days));
export const endAnnouncementAction = async (id: string) => change("manage", [id], (me) => endAnnouncement(me, id));

export const replyTicketAction = async (ticketId: string, _prev: FormActionState, formData: FormData) =>
  changeWith("support", [ticketId], replySchema, all(formData), (me, { body }) => replyToTicket(ticketId, { userId: me }, body));
export const closeTicketAction = async (ticketId: string) => change("support", [ticketId], () => closeTicket(ticketId));

export const disableUserAction = async (userId: string, disabled: boolean) =>
  change("manage", [userId], (me) => setUserDisabled(me, userId, disabled === true));
export const logoutUserAction = async (userId: string) => change("support", [userId], (me) => endUserLogins(me, userId));
export const resetTwoStepAction = async (userId: string) => change("manage", [userId], (me) => resetUserTwoStep(me, userId));
export const platformRoleAction = async (userId: string, _prev: FormActionState, formData: FormData) =>
  changeWith("manage", [userId], platformRoleSchema, all(formData), (me, { role }) => setPlatformRole(me, userId, role));
export const sendResetAction = async (userId: string) =>
  change("support", [userId], async (me) => {
    const user = await getUser(userId);
    if (!user || user.disabledAt) throw new AppError("This account is switched off");
    if (!user.email) throw new AppError("This guest logs in with a phone code and has no password");
    await sendPasswordReset(user.email);
    await noteResetSent(me, userId);
  });

export const clearErrorAction = async (fingerprint: string) => change("manage", [], () => clearError(String(fingerprint)));
export const settleProblemAction = async (eventId: string) =>
  change("billing", [], async (me) => {
    await settleWebhookProblem(String(eventId));
    await logPlatform(db, { userId: me, action: "payment.settled", summary: `Marked the payment message ${eventId} as solved by hand` });
  });

export const suspendSupplierAction = async (organizationId: string, _prev: FormActionState, formData: FormData) =>
  changeWith("manage", [organizationId], reasonFormSchema, all(formData), (me, { reason }) => setOrganizationSuspended(me, organizationId, reason));
export const resumeSupplierAction = async (organizationId: string) =>
  change("manage", [organizationId], (me) => setOrganizationSuspended(me, organizationId, null));
