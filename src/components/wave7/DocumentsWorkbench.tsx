"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  Archive,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderPlus,
  Paperclip,
  Plus,
  Search,
  Stamp,
} from "lucide-react";
import {
  archiveErpDocumentAction,
  createErpDocumentAction,
  upsertDocumentFolderAction,
} from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type {
  BranchRecord,
  DocumentAttachmentRecord,
  ErpDocumentFolderRecord,
  ErpDocumentRecord,
} from "@/types";

interface DocumentsWorkbenchProps {
  folders: ErpDocumentFolderRecord[];
  documents: ErpDocumentRecord[];
  attachments: DocumentAttachmentRecord[];
  branches: BranchRecord[];
  activeBranchId: string | "all";
  canManage: boolean;
}

export function DocumentsWorkbench({
  folders,
  documents,
  attachments,
  branches,
  activeBranchId,
  canManage,
}: DocumentsWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [selectedFolder, setSelectedFolder] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"active" | "archived">("active");
  const [viewTab, setViewTab] = useState<"archive" | "attachments">("archive");
  const [search, setSearch] = useState("");
  const [showDocModal, setShowDocModal] = useState(false);
  const [showFolderModal, setShowFolderModal] = useState(false);

  // Document form
  const [folderId, setFolderId] = useState(folders[0]?.id ?? "");
  const [branchId, setBranchId] = useState(
    activeBranchId !== "all" ? activeBranchId : ""
  );
  const [titleAr, setTitleAr] = useState("");
  const [fileName, setFileName] = useState("");
  const [externalUrl, setExternalUrl] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [notes, setNotes] = useState("");

  // Folder form
  const [folderName, setFolderName] = useState("");
  const [folderColor, setFolderColor] = useState("teal");
  const [folderDesc, setFolderDesc] = useState("");

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (d.status !== statusFilter) return false;
      if (selectedFolder !== "all" && d.folder_id !== selectedFolder) return false;
      if (!q) return true;
      return (
        d.title_ar.toLowerCase().includes(q) ||
        d.file_name.toLowerCase().includes(q) ||
        d.document_code.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [documents, selectedFolder, statusFilter, search]);

  const handleSaveDoc = (e: React.FormEvent) => {
    e.preventDefault();
    const tags = tagsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    startTransition(async () => {
      const res = await createErpDocumentAction({
        folderId: folderId || null,
        branchId: branchId || null,
        titleAr,
        fileName: fileName || `${titleAr}.pdf`,
        externalUrl: externalUrl || null,
        tags,
        notes: notes || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        setShowDocModal(false);
        setTitleAr("");
        setFileName("");
        setExternalUrl("");
        setTagsRaw("");
        setNotes("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleSaveFolder = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertDocumentFolderAction({
        nameAr: folderName,
        color: folderColor,
        description: folderDesc || null,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        setShowFolderModal(false);
        setFolderName("");
        setFolderDesc("");
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleToggleArchive = (docId: string) => {
    startTransition(async () => {
      const res = await archiveErpDocumentAction(docId);
      if (res.status === "success") {
        pushToast({ title: "تم التحديث", description: res.message, variant: "info" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setViewTab("archive")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              viewTab === "archive"
                ? "bg-brand-600 text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            الأرشيف المركزي ({documents.length})
          </button>
          <button
            type="button"
            onClick={() => setViewTab("attachments")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold ${
              viewTab === "attachments"
                ? "bg-brand-600 text-white"
                : "text-slate-600 dark:text-slate-300"
            }`}
          >
            مرفقات الفواتير والسندات ({attachments.length})
          </button>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowFolderModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <FolderPlus className="h-3.5 w-3.5 text-amber-500" />
              <span>مجلد جديد</span>
            </button>
            <button
              type="button"
              onClick={() => setShowDocModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة مستند</span>
            </button>
          </div>
        ) : null}
      </div>

      {viewTab === "archive" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Folders Sidebar */}
          <Card className="p-4 lg:col-span-3">
            <h2 className="mb-3 text-xs font-extrabold uppercase tracking-wide text-slate-500">
              مجلدات الشركة
            </h2>
            <div className="space-y-1 text-xs">
              <button
                type="button"
                onClick={() => setSelectedFolder("all")}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 font-semibold ${
                  selectedFolder === "all"
                    ? "bg-brand-50 text-brand-700 ring-1 ring-brand-200/80 dark:bg-brand-950/50 dark:text-brand-300"
                    : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <FolderOpen className="h-4 w-4" />
                  <span>جميع المستندات</span>
                </span>
                <span className="font-mono text-[11px]">{documents.length}</span>
              </button>
              {folders.map((f) => {
                const count = documents.filter((d) => d.folder_id === f.id).length;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFolder(f.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 font-semibold ${
                      selectedFolder === f.id
                        ? "bg-brand-50 text-brand-700 ring-1 ring-brand-200/80 dark:bg-brand-950/50 dark:text-brand-300"
                        : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 truncate">
                      <FolderOpen className="h-4 w-4 shrink-0 text-brand-600" />
                      <span className="truncate">{f.name_ar}</span>
                    </span>
                    <span className="font-mono text-[11px]">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <p className="mb-2 text-[11px] font-bold text-slate-500">حالة الأرشفة</p>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setStatusFilter("active")}
                  className={`flex-1 rounded-lg py-1.5 font-semibold ${
                    statusFilter === "active"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-slate-50 text-slate-600"
                  }`}
                >
                  نشط
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter("archived")}
                  className={`flex-1 rounded-lg py-1.5 font-semibold ${
                    statusFilter === "archived"
                      ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                      : "bg-slate-50 text-slate-600"
                  }`}
                >
                  مؤرشف
                </button>
              </div>
            </div>
          </Card>

          {/* Documents List */}
          <Card className="lg:col-span-9">
            <CardHeader
              title="المستندات والملفات"
              subtitle="أرشفة، تصنيف بالوسوم، وإرسال فوري للتوقيع الإلكتروني"
              action={
                <div className="relative">
                  <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="بحث بالاسم أو الوسم..."
                    className="h-8 w-48 rounded-lg border border-slate-200 bg-white ps-8 pe-3 text-xs focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              }
            />

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredDocs.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-400">
                  لا توجد مستندات مطابقة في هذا المجلد.
                </div>
              ) : (
                filteredDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-4 p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40">
                        <FileText className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] font-bold text-slate-400">
                            {doc.document_code}
                          </span>
                          <p className="text-sm font-bold text-slate-900 dark:text-white">
                            {doc.title_ar}
                          </p>
                          <Badge variant="brand">{doc.folder_name_ar}</Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {doc.file_name}
                          {doc.notes ? ` • ${doc.notes}` : ""}
                        </p>
                        {doc.tags.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {doc.tags.map((tg) => (
                              <span
                                key={tg}
                                className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              >
                                #{tg}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {doc.external_url ? (
                        <a
                          href={doc.external_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>فتح</span>
                        </a>
                      ) : null}
                      <Link
                        href="/esign"
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-[11px] font-bold text-brand-700 hover:bg-brand-100 dark:bg-brand-950/50 dark:text-brand-300"
                      >
                        <Stamp className="h-3.5 w-3.5" />
                        <span>إرسال للتوقيع</span>
                      </Link>
                      {canManage ? (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleToggleArchive(doc.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          <span>{doc.status === "active" ? "أرشفة" : "استعادة"}</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      ) : (
        <Card>
          <CardHeader
            title="مرفقات الفواتير والعمليات المالية"
            subtitle="جميع المرفقات المرتبطة بفواتير المبيعات والمشتريات من Wave 6"
          />
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {attachments.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                لا توجد مرفقات عمليات مسجلة بعد.
              </div>
            ) : (
              attachments.map((att) => (
                <div key={att.id} className="flex items-center justify-between gap-4 p-4 text-xs">
                  <div className="flex items-center gap-3">
                    <Paperclip className="h-4 w-4 text-brand-600" />
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{att.file_name}</p>
                      <p className="text-[11px] text-slate-500">
                        {att.entity_type} • {att.storage_provider}
                      </p>
                    </div>
                  </div>
                  <Link
                    href={
                      att.entity_type === "sales_invoice"
                        ? `/sales/${att.entity_id}`
                        : `/purchases/${att.entity_id}`
                    }
                    className="font-bold text-brand-700 hover:underline dark:text-brand-300"
                  >
                    فتح المستند المرتبط ←
                  </Link>
                </div>
              ))
            )}
          </div>
        </Card>
      )}

      {/* Create Document Modal */}
      {showDocModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              إضافة مستند للأرشيف الرقمي
            </h2>
            <form onSubmit={handleSaveDoc} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">المجلد</label>
                  <select
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">بدون مجلد</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الفرع</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">عام على الشركة</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name_ar || b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">عنوان المستند *</label>
                <input
                  required
                  type="text"
                  value={titleAr}
                  onChange={(e) => setTitleAr(e.target.value)}
                  placeholder="مثال: عقد توريد ملابس موسم الشتاء 2026"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold">اسم الملف *</label>
                  <input
                    required
                    type="text"
                    value={fileName}
                    onChange={(e) => setFileName(e.target.value)}
                    placeholder="contract-2026.pdf"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">الوسوم (مفصولة بفاصلة)</label>
                  <input
                    type="text"
                    value={tagsRaw}
                    onChange={(e) => setTagsRaw(e.target.value)}
                    placeholder="عقد, توريد, مهم"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">رابط الملف السحابي (اختياري)</label>
                <input
                  type="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">ملاحظات</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDocModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-600 px-4 py-2 font-bold text-white"
                >
                  حفظ المستند
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Create Folder Modal */}
      {showFolderModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              إنشاء مجلد جديد
            </h2>
            <form onSubmit={handleSaveFolder} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">اسم المجلد *</label>
                <input
                  required
                  type="text"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="مثال: عقود الإيجار والفروع"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">اللون المميز</label>
                <select
                  value={folderColor}
                  onChange={(e) => setFolderColor(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="teal">فيروزي</option>
                  <option value="plum">أرجواني</option>
                  <option value="amber">عنبري</option>
                  <option value="sky">سماوي</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">وصف مختصر</label>
                <input
                  type="text"
                  value={folderDesc}
                  onChange={(e) => setFolderDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowFolderModal(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-700 px-4 py-2 font-bold text-white"
                >
                  حفظ المجلد
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
