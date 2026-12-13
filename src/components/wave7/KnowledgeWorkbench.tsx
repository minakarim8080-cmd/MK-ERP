"use client";

import { useMemo, useState, useTransition } from "react";
import { BookOpen, Edit3, Pin, Plus, Search, Trash2 } from "lucide-react";
import {
  deleteKnowledgeArticleAction,
  upsertKnowledgeArticleAction,
} from "@/app/actions/wave7";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { useUiPreferences } from "@/components/ui/UiPreferencesProvider";
import type { KnowledgeArticleRecord, KnowledgeCategory } from "@/types";

const CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  sop: "إجراءات تشغيل (SOP)",
  finance_policy: "سياسات مالية",
  hr_guide: "دليل الموارد البشرية",
  sales_playbook: "دليل المبيعات والعملاء",
  it_manual: "دليل تقني",
  general: "عام",
};

interface KnowledgeWorkbenchProps {
  articles: KnowledgeArticleRecord[];
  canManage: boolean;
}

export function KnowledgeWorkbench({ articles, canManage }: KnowledgeWorkbenchProps) {
  const { pushToast } = useUiPreferences();
  const [isPending, startTransition] = useTransition();
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [selectedId, setSelectedId] = useState<string>(articles[0]?.id ?? "");
  const [showEditor, setShowEditor] = useState(false);

  // Editor form
  const [editId, setEditId] = useState<string | null>(null);
  const [titleAr, setTitleAr] = useState("");
  const [category, setCategory] = useState<KnowledgeCategory>("sop");
  const [summary, setSummary] = useState("");
  const [contentMd, setContentMd] = useState("");
  const [isPinned, setIsPinned] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (catFilter !== "all" && a.category !== catFilter) return false;
      if (!q) return true;
      return (
        a.title_ar.toLowerCase().includes(q) ||
        (a.summary ?? "").toLowerCase().includes(q) ||
        a.content_md.toLowerCase().includes(q)
      );
    });
  }, [articles, catFilter, search]);

  const activeArticle =
    filtered.find((a) => a.id === selectedId) ?? filtered[0] ?? null;

  const openNewEditor = () => {
    setEditId(null);
    setTitleAr("");
    setCategory("sop");
    setSummary("");
    setContentMd("");
    setIsPinned(false);
    setShowEditor(true);
  };

  const openEditEditor = (art: KnowledgeArticleRecord) => {
    setEditId(art.id);
    setTitleAr(art.title_ar);
    setCategory(art.category);
    setSummary(art.summary ?? "");
    setContentMd(art.content_md);
    setIsPinned(art.is_pinned);
    setShowEditor(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await upsertKnowledgeArticleAction({
        articleId: editId,
        titleAr,
        category,
        summary: summary || null,
        contentMd,
        isPinned,
        isPublished: true,
      });
      if (res.status === "success") {
        pushToast({ title: "تم الحفظ", description: res.message, variant: "success" });
        setShowEditor(false);
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  const handleDelete = (id: string) => {
    startTransition(async () => {
      const res = await deleteKnowledgeArticleAction(id);
      if (res.status === "success") {
        pushToast({ title: "تم الحذف", description: res.message, variant: "info" });
      } else {
        pushToast({ title: "خطأ", description: res.message, variant: "error" });
      }
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في المعرفة والأدلة..."
              className="h-9 w-56 rounded-xl border border-slate-200 bg-white ps-8 pe-3 text-xs focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="all">جميع التصنيفات</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={openNewEditor}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700"
          >
            <Plus className="h-4 w-4" />
            <span>مقال / دليل جديد</span>
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Articles List */}
        <Card className="p-3 lg:col-span-4">
          <p className="mb-2 px-2 text-[11px] font-extrabold uppercase text-slate-400">
            الأدلة والمقالات ({filtered.length})
          </p>
          <div className="max-h-[560px] space-y-1.5 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-400">
                لا توجد مقالات مطابقة بعد.
              </p>
            ) : (
              filtered.map((art) => (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => setSelectedId(art.id)}
                  className={`w-full rounded-xl p-3 text-start transition-colors ${
                    activeArticle?.id === art.id
                      ? "bg-brand-50/90 ring-1 ring-brand-200 dark:bg-brand-950/40 dark:ring-brand-800"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-slate-400">
                      {art.article_code}
                    </span>
                    {art.is_pinned ? (
                      <Pin className="h-3 w-3 text-amber-500" />
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-900 dark:text-white">
                    {art.title_ar}
                  </p>
                  <p className="mt-1 text-[11px] text-brand-600 dark:text-brand-400">
                    {CATEGORY_LABELS[art.category]}
                  </p>
                </button>
              ))
            )}
          </div>
        </Card>

        {/* Reader Pane */}
        <Card className="p-6 lg:col-span-8">
          {!activeArticle ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <BookOpen className="h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-bold text-slate-600">
                اختر مقالًا من القائمة أو أضف دليل عمل جديد للشركة
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="brand">
                      {CATEGORY_LABELS[activeArticle.category]}
                    </Badge>
                    {activeArticle.is_pinned ? (
                      <Badge variant="amber">مثبت في الأعلى</Badge>
                    ) : null}
                    <span className="font-mono text-[11px] text-slate-400">
                      {activeArticle.article_code}
                    </span>
                  </div>
                  <h2 className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white">
                    {activeArticle.title_ar}
                  </h2>
                  {activeArticle.summary ? (
                    <p className="mt-1 text-xs text-slate-500">{activeArticle.summary}</p>
                  ) : null}
                </div>

                {canManage ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditEditor(activeArticle)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => handleDelete(activeArticle.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>حذف</span>
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="space-y-3 whitespace-pre-wrap text-sm leading-7 text-slate-700 dark:text-slate-200">
                {activeArticle.content_md}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Editor Modal */}
      {showEditor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {editId ? "تعديل المقال" : "إضافة مقال / دليل جديد"}
            </h2>
            <form onSubmit={handleSave} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-semibold">العنوان *</label>
                  <input
                    required
                    type="text"
                    value={titleAr}
                    onChange={(e) => setTitleAr(e.target.value)}
                    placeholder="مثال: خطوات إقفال الخزينة اليومي بالفروع"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold">التصنيف</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block font-semibold">ملخص تنفيذي</label>
                <input
                  type="text"
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">المحتوى الكامل *</label>
                <textarea
                  required
                  rows={8}
                  value={contentMd}
                  onChange={(e) => setContentMd(e.target.value)}
                  placeholder="اكتب الخطوات التفصيلية أو السياسة الداخلية هنا..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 leading-relaxed dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                />
                <span>تثبيت المقال في أعلى قاعدة المعرفة</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 font-semibold text-slate-600"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isPending}
                  className="rounded-xl bg-brand-600 px-4 py-2 font-bold text-white"
                >
                  حفظ ونشر
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
