"use client";

import { useMemo, useState, useTransition } from "react";
import { Plus, Shield, Trash2 } from "lucide-react";
import {
  deleteCustomRoleAction,
  upsertCustomRoleAction,
} from "@/app/actions/users-roles";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { PermissionRecord } from "@/types";

export interface RoleWithPermsItem {
  id: string;
  code: string;
  name: string;
  name_ar: string;
  description_ar: string | null;
  is_system: boolean;
  permissions: string[];
}

interface RolesMatrixManagerProps {
  roles: RoleWithPermsItem[];
  allPermissions: PermissionRecord[];
  canManageRoles: boolean;
}

export function RolesMatrixManager({
  roles,
  allPermissions,
  canManageRoles,
}: RolesMatrixManagerProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();

  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [nameAr, setNameAr] = useState("");
  const [descriptionAr, setDescriptionAr] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const groupedPermissions = useMemo(() => {
    const map = new Map<string, PermissionRecord[]>();
    for (const perm of allPermissions) {
      const list = map.get(perm.module) ?? [];
      list.push(perm);
      map.set(perm.module, list);
    }
    return Array.from(map.entries());
  }, [allPermissions]);

  const startEditCustomRole = (role: RoleWithPermsItem) => {
    setEditingRoleId(role.id);
    setNameAr(role.name_ar);
    setDescriptionAr(role.description_ar ?? "");
    setSelectedKeys(role.permissions);
  };

  const resetForm = () => {
    setEditingRoleId(null);
    setNameAr("");
    setDescriptionAr("");
    setSelectedKeys([]);
  };

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleSaveRole = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertCustomRoleAction({
        roleId: editingRoleId,
        nameAr,
        descriptionAr,
        permissionKeys: selectedKeys,
      });
      pushToast({
        title: res.status === "success" ? "تم الحفظ" : "خطأ",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
      if (res.status === "success") resetForm();
    });
  };

  const handleDeleteRole = (roleId: string) => {
    startTransition(async () => {
      const res = await deleteCustomRoleAction(roleId);
      pushToast({
        title: res.status === "success" ? "تم الحذف" : "تعذّر الحذف",
        description: res.message,
        variant: res.status === "success" ? "success" : "error",
      });
    });
  };

  return (
    <div className="space-y-6">
      {canManageRoles ? (
        <Card>
          <CardHeader
            title={
              editingRoleId
                ? "تعديل دور مخصّص ومصفوفة صلاحياته"
                : "إنشاء دور وظيفي مخصّص (Custom Role Builder)"
            }
            subtitle="حدّد الصلاحيات التفصيلية لكل وحدة (قراءة، إنشاء، اعتماد، ترحيل، عكس، تصدير)."
          />
          <form onSubmit={handleSaveRole} className="space-y-4 p-5">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <input
                type="text"
                required
                value={nameAr}
                onChange={(e) => setNameAr(e.target.value)}
                placeholder="اسم الدور الوظيفي بالعربية * (مثال: مراجع مبيعات وفواتير)"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="text"
                value={descriptionAr}
                onChange={(e) => setDescriptionAr(e.target.value)}
                placeholder="وصف مختصر للدور"
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {groupedPermissions.map(([modName, perms]) => (
                <div
                  key={modName}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <p className="mb-2 border-b border-slate-200 pb-1.5 font-mono text-[11px] font-bold uppercase text-brand-700 dark:border-slate-800 dark:text-brand-300">
                    {modName}
                  </p>
                  <div className="space-y-1.5">
                    {perms.map((p) => (
                      <label
                        key={p.key}
                        className="flex cursor-pointer items-start gap-2 text-[11px]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedKeys.includes(p.key)}
                          onChange={() => toggleKey(p.key)}
                          className="mt-0.5"
                        />
                        <div>
                          <p className="font-medium text-slate-800 dark:text-slate-200">
                            {p.description_ar}
                          </p>
                          <p className="font-mono text-[10px] text-slate-400">
                            {p.key}
                          </p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              {editingRoleId ? (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold"
                >
                  إلغاء التعديل
                </button>
              ) : null}
              <button
                type="submit"
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>
                  {editingRoleId
                    ? "حفظ تعديلات الدور"
                    : `حفظ الدور (${selectedKeys.length} صلاحية)`}
                </span>
              </button>
            </div>
          </form>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((role) => (
          <Card key={role.id}>
            <CardHeader
              title={role.name_ar}
              subtitle={role.description_ar ?? role.code}
              action={
                <div className="flex items-center gap-1.5">
                  <Badge variant={role.is_system ? "brand" : "emerald"}>
                    <Shield className="me-1 inline h-3 w-3" />
                    {role.is_system ? "دور قياسي محمي" : "دور مخصّص"}
                  </Badge>
                  {canManageRoles && !role.is_system ? (
                    <>
                      <button
                        type="button"
                        onClick={() => startEditCustomRole(role)}
                        className="rounded border border-slate-200 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 dark:border-slate-700"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDeleteRole(role.id)}
                        className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700"
                        title="حذف الدور"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : null}
                </div>
              }
            />
            <div className="flex flex-wrap gap-1.5 p-5">
              {role.permissions.length === 0 ? (
                <span className="text-xs text-slate-400">
                  لا توجد صلاحيات مرتبطة.
                </span>
              ) : (
                role.permissions.map((key) => (
                  <span
                    key={key}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {key}
                  </span>
                ))
              )}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
