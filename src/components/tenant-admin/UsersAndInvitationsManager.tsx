"use client";

import { useState, useTransition } from "react";
import {
  Ban,
  Building2,
  CheckCircle2,
  Copy,
  KeyRound,
  MailPlus,
  ShieldAlert,
  UserCheck,
  UserX,
} from "lucide-react";
import {
  createInvitationAction,
  createLegalEntityAction,
  revokeInvitationAction,
  toggleSegregationOfDutiesAction,
  updateMembershipAction,
} from "@/app/actions/users-roles";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  BranchRecord,
  BranchScope,
  LegalEntityRecord,
  TenantInvitationRecord,
} from "@/types";

export interface MemberItem {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  roleId: string;
  roleCode: string;
  roleNameAr: string;
  branchScope: BranchScope;
  assignedBranchIds: string[];
  status: "invited" | "active" | "suspended";
  createdAt: string;
}

export interface RoleOption {
  id: string;
  code: string;
  name_ar: string;
}

interface UsersAndInvitationsManagerProps {
  currentUserId: string;
  maxUsers: number;
  sodEnforced: boolean;
  members: MemberItem[];
  invitations: TenantInvitationRecord[];
  roles: RoleOption[];
  branches: BranchRecord[];
  legalEntities: LegalEntityRecord[];
  canManageMembers: boolean;
  canManageSettings: boolean;
}

export function UsersAndInvitationsManager({
  currentUserId,
  maxUsers,
  sodEnforced: initialSod,
  members,
  invitations,
  roles,
  branches,
  legalEntities,
  canManageMembers,
  canManageSettings,
}: UsersAndInvitationsManagerProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  // Invite form state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleId, setInviteRoleId] = useState(roles[0]?.id ?? "");
  const [inviteScope, setInviteScope] = useState<BranchScope>("all");
  const [inviteBranchIds, setInviteBranchIds] = useState<string[]>([]);
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  // Membership inline editing state
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editRoleId, setEditRoleId] = useState("");
  const [editScope, setEditScope] = useState<BranchScope>("all");
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);
  const [editStatus, setEditStatus] = useState<"active" | "suspended">("active");

  // Segregation of duties toggle
  const [sodEnforced, setSodEnforced] = useState(initialSod);

  // Legal entity add form
  const [leCode, setLeCode] = useState("");
  const [leNameAr, setLeNameAr] = useState("");
  const [leTrn, setLeTrn] = useState("");

  const toggleBranchSelection = (
    list: string[],
    setList: (next: string[]) => void,
    branchId: string
  ) => {
    setList(
      list.includes(branchId)
        ? list.filter((id) => id !== branchId)
        : [...list, branchId]
    );
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createInvitationAction({
        email: inviteEmail,
        roleId: inviteRoleId,
        branchScope: inviteScope,
        branchIds: inviteBranchIds,
      });
      pushToast({
        title: res.status === "success" ? "تم إرسال الدعوة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setInviteEmail("");
        setCreatedToken(res.inviteToken ?? null);
      }
    });
  };

  const openEditMember = (m: MemberItem) => {
    setEditingMemberId(m.id);
    setEditRoleId(m.roleId);
    setEditScope(m.branchScope);
    setEditBranchIds(m.assignedBranchIds);
    setEditStatus(m.status === "suspended" ? "suspended" : "active");
  };

  const handleSaveMember = (memberId: string, overrideStatus?: "active" | "suspended") => {
    startTransition(async () => {
      const target = members.find((m) => m.id === memberId);
      if (!target) return;
      const isCurrentlyEditing = editingMemberId === memberId;
      const res = await updateMembershipAction({
        membershipId: memberId,
        roleId: isCurrentlyEditing ? editRoleId : target.roleId,
        branchScope: isCurrentlyEditing ? editScope : target.branchScope,
        branchIds: isCurrentlyEditing ? editBranchIds : target.assignedBranchIds,
        status:
          overrideStatus ??
          (isCurrentlyEditing
            ? editStatus
            : target.status === "suspended"
              ? "suspended"
              : "active"),
      });
      pushToast({
        title: res.status === "success" ? "تم تحديث العضوية" : "تعذّر التحديث",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") setEditingMemberId(null);
    });
  };

  const handleToggleSod = () => {
    const next = !sodEnforced;
    startTransition(async () => {
      const res = await toggleSegregationOfDutiesAction(next);
      if (res.status === "success") {
        setSodEnforced(next);
      }
      pushToast({
        title: res.status === "success" ? "تم التحديث" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  const handleCreateLegalEntity = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await createLegalEntityAction({
        code: leCode,
        legal_name_ar: leNameAr,
        legal_name_en: leNameAr,
        tax_registration_number: leTrn,
      });
      pushToast({
        title: res.status === "success" ? "تمت الإضافة" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") {
        setLeCode("");
        setLeNameAr("");
        setLeTrn("");
      }
    });
  };

  const inviteUrl =
    createdToken && typeof window !== "undefined"
      ? `${window.location.origin}/invite/${createdToken}`
      : createdToken
        ? `/invite/${createdToken}`
        : null;

  return (
    <div className="space-y-6">
      {/* 1. Segregation of Duties & Quota Control */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-brand-600" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  فصل الواجبات في الاعتمادات (Segregation of Duties)
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                عند التفعيل، يمنع الخادم منشئ القيد اليومي أو السند من اعتماد
                المستند نفسه، ويشترط مراجعًا أو رئيس حسابات آخر.
              </p>
            </div>
            <Badge variant={sodEnforced ? "emerald" : "slate"}>
              {sodEnforced ? "مفعّل إلزاميًا" : "اختياري"}
            </Badge>
          </div>
          {canManageSettings ? (
            <div className="mt-4">
              <button
                type="button"
                disabled={isPending}
                onClick={handleToggleSod}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {sodEnforced
                  ? "تعطيل إلزامية فصل الواجبات"
                  : "تفعيل فصل الواجبات الصارم"}
              </button>
            </div>
          ) : null}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-brand-600" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                الكيانات القانونية والضريبية ({legalEntities.length})
              </h2>
            </div>
            <Badge variant="brand">
              المستخدمون {members.filter((m) => m.status === "active").length} /{" "}
              {maxUsers}
            </Badge>
          </div>
          <div className="mt-3 space-y-1.5 text-xs">
            {legalEntities.map((le) => (
              <div
                key={le.id}
                className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60"
              >
                <div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {le.code}
                  </span>{" "}
                  <span className="font-semibold">{le.legal_name_ar}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  {le.tax_registration_number || "بدون رقم ضريبي"}
                </span>
              </div>
            ))}
          </div>
          {canManageSettings ? (
            <form
              onSubmit={handleCreateLegalEntity}
              className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4"
            >
              <input
                type="text"
                required
                value={leCode}
                onChange={(e) => setLeCode(e.target.value)}
                placeholder="الكود (LE-02)"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                required
                value={leNameAr}
                onChange={(e) => setLeNameAr(e.target.value)}
                placeholder="الاسم القانوني *"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 sm:col-span-2"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={leTrn}
                  onChange={(e) => setLeTrn(e.target.value)}
                  placeholder="الرقم الضريبي"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  disabled={isPending}
                  className="shrink-0 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
                >
                  إضافة
                </button>
              </div>
            </form>
          ) : null}
        </Card>
      </div>

      {/* 2. Invite New Member */}
      {canManageMembers ? (
        <Card>
          <CardHeader
            title="دعوة مستخدم جديد للشركة (Secure Invitation)"
            subtitle="تُولّد رمز دعوة مشفر لمرة واحدة مربوطًا بالبريد الإلكتروني، والدور الوظيفي، ونطاق الفروع المصرح به."
          />
          <form onSubmit={handleInviteSubmit} className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="البريد الإلكتروني للموظف *"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={inviteRoleId}
                onChange={(e) => setInviteRoleId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name_ar} ({r.code})
                  </option>
                ))}
              </select>
              <select
                value={inviteScope}
                onChange={(e) => setInviteScope(e.target.value as BranchScope)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="all">كل فروع الشركة</option>
                <option value="assigned">فروع محددة فقط</option>
              </select>
            </div>

            {inviteScope === "assigned" ? (
              <div className="flex flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                {branches.map((b) => (
                  <label
                    key={b.id}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={inviteBranchIds.includes(b.id)}
                      onChange={() =>
                        toggleBranchSelection(
                          inviteBranchIds,
                          setInviteBranchIds,
                          b.id
                        )
                      }
                    />
                    <span>{b.name_ar || b.name}</span>
                  </label>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              {inviteUrl ? (
                <div className="flex flex-1 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                  <KeyRound className="h-4 w-4 shrink-0" />
                  <code className="truncate font-mono text-[11px]">
                    {inviteUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(inviteUrl);
                      pushToast({
                        title: "تم النسخ",
                        description: "تم نسخ رابط الدعوة إلى الحافظة.",
                        variant: "success",
                      });
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-[11px] font-semibold text-white"
                  >
                    <Copy className="h-3 w-3" />
                    <span>نسخ</span>
                  </button>
                </div>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <MailPlus className="h-4 w-4" />
                <span>إصدار دعوة انضمام</span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* 3. Active & Suspended Memberships */}
      <Card className="overflow-hidden">
        <CardHeader
          title="عضويات المستخدمين وصلاحيات الفروع"
          subtitle="تعديل الدور الوظيفي، تقييد الفروع، أو تعليق الوصول فورًا على مستوى الخادم وRLS."
        />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <th className="px-4 py-3 text-start">المستخدم</th>
                <th className="px-4 py-3 text-start">الدور</th>
                <th className="px-4 py-3 text-start">نطاق الفروع</th>
                <th className="px-4 py-3 text-start">الحالة</th>
                <th className="px-4 py-3 text-start">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {members.map((m) => {
                const isEditing = editingMemberId === m.id;
                const isSelf = m.userId === currentUserId;
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {m.fullName}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {m.email}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {isEditing ? (
                        <select
                          value={editRoleId}
                          onChange={(e) => setEditRoleId(e.target.value)}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                        >
                          {roles.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name_ar}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Badge variant="brand">{m.roleNameAr}</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <select
                            value={editScope}
                            onChange={(e) =>
                              setEditScope(e.target.value as BranchScope)
                            }
                            className="rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                          >
                            <option value="all">كل الفروع</option>
                            <option value="assigned">فروع محددة</option>
                          </select>
                          {editScope === "assigned" ? (
                            <div className="flex flex-wrap gap-1.5">
                              {branches.map((b) => (
                                <label
                                  key={b.id}
                                  className="inline-flex items-center gap-1 text-[11px]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={editBranchIds.includes(b.id)}
                                    onChange={() =>
                                      toggleBranchSelection(
                                        editBranchIds,
                                        setEditBranchIds,
                                        b.id
                                      )
                                    }
                                  />
                                  <span>{b.name_ar || b.name}</span>
                                </label>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : m.branchScope === "all" ? (
                        <span className="text-slate-600 dark:text-slate-300">
                          جميع فروع الشركة
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300">
                          فروع محددة ({m.assignedBranchIds.length})
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          m.status === "active"
                            ? "emerald"
                            : m.status === "suspended"
                              ? "rose"
                              : "amber"
                        }
                      >
                        {m.status === "active"
                          ? "نشط"
                          : m.status === "suspended"
                            ? "موقوف"
                            : "مدعو"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {canManageMembers ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                disabled={isPending}
                                onClick={() => handleSaveMember(m.id)}
                                className="rounded bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMemberId(null)}
                                className="rounded border border-slate-200 px-2.5 py-1 text-[11px]"
                              >
                                إلغاء
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditMember(m)}
                                className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700"
                              >
                                تعديل النطاق
                              </button>
                              {!isSelf ? (
                                m.status === "active" ? (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      handleSaveMember(m.id, "suspended")
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700"
                                  >
                                    <UserX className="h-3 w-3" />
                                    <span>تعليق</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isPending}
                                    onClick={() =>
                                      handleSaveMember(m.id, "active")
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700"
                                  >
                                    <UserCheck className="h-3 w-3" />
                                    <span>تفعيل</span>
                                  </button>
                                )
                              ) : null}
                            </>
                          )}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* 4. Invitations Register */}
      <Card className="overflow-hidden">
        <CardHeader title="سجل الدعوات المرسلة" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-start text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                <th className="px-4 py-3 text-start">البريد الإلكتروني</th>
                <th className="px-4 py-3 text-start">الدور</th>
                <th className="px-4 py-3 text-start">النطاق</th>
                <th className="px-4 py-3 text-start">الحالة</th>
                <th className="px-4 py-3 text-start">الانتهاء</th>
                <th className="px-4 py-3 text-start">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {invitations.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-slate-400"
                  >
                    لا توجد دعوات مسجلة بعد.
                  </td>
                </tr>
              ) : (
                invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 font-mono">{inv.email}</td>
                    <td className="px-4 py-3">{inv.role_name_ar || "—"}</td>
                    <td className="px-4 py-3">
                      {inv.branch_scope === "all"
                        ? "كل الفروع"
                        : `${inv.assigned_branch_ids.length} فروع`}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          inv.status === "accepted"
                            ? "emerald"
                            : inv.status === "pending"
                              ? "amber"
                              : "rose"
                        }
                      >
                        {inv.status === "accepted"
                          ? "مقبولة"
                          : inv.status === "pending"
                            ? "بانتظار القبول"
                            : inv.status === "revoked"
                              ? "ملغاة"
                              : "منتهية"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {inv.expires_at.slice(0, 10)}
                    </td>
                    <td className="px-4 py-3">
                      {canManageMembers && inv.status === "pending" ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => {
                            startTransition(async () => {
                              const res = await revokeInvitationAction(inv.id);
                              pushToast({
                                title:
                                  res.status === "success" ? "تم الإلغاء" : "خطأ",
                                description: res.message,
                                variant:
                                  res.status === "success" ? "success" : "error",
                              });
                            });
                          }}
                          className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700"
                        >
                          <Ban className="h-3 w-3" />
                          <span>إلغاء الدعوة</span>
                        </button>
                      ) : inv.status === "accepted" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>انضم</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
