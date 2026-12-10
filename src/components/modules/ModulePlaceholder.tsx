import Link from "next/link";
import { ArrowRight, CheckCircle2, Layers, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader } from "@/components/ui/Card";
import type { ModulePlaceholderMeta } from "@/types";

interface ModulePlaceholderProps {
  meta: ModulePlaceholderMeta;
}

export function ModulePlaceholder({ meta }: ModulePlaceholderProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              {meta.title}
            </h1>
            <Badge variant="brand">{meta.phaseLabel}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">{meta.subtitle}</p>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
          <span>العودة إلى لوحة التحكم</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader
            title="نطاق الوحدة داخل MK ERP"
            subtitle="تم تجهيز المسار والهيكل متعدد المستأجرين دون تنفيذ معاملات مالية أو مخزنية في هذه المرحلة"
            action={
              <Layers className="h-4 w-4 text-slate-400" aria-hidden="true" />
            }
          />
          <div className="space-y-5 p-5">
            <p className="text-sm leading-relaxed text-slate-700">
              {meta.description}
            </p>

            <div>
              <h3 className="mb-3 text-xs font-semibold text-slate-500">
                الوظائف المخطط بناؤها لاحقًا
              </h3>
              <ul className="space-y-2.5">
                {meta.plannedCapabilities.map((capability) => (
                  <li
                    key={capability}
                    className="flex items-start gap-2.5 rounded-lg border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-700"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
                      aria-hidden="true"
                    />
                    <span>{capability}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader
            title="العزل متعدد المستأجرين"
            subtitle="ضوابط الأمان في MK ERP"
            action={
              <ShieldCheck
                className="h-4 w-4 text-brand-600"
                aria-hidden="true"
              />
            }
          />
          <div className="space-y-4 p-5 text-sm">
            <p className="leading-relaxed text-slate-600">
              {meta.multiTenantNote}
            </p>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-xs text-slate-600">
              <p className="font-semibold text-slate-900">حالة التنفيذ الحالية</p>
              <ul className="mt-2 space-y-1.5">
                <li>• البنية متعددة المستأجرين (tenant_id + RLS): جاهزة</li>
                <li>• جداول العمليات المحاسبية/المخزنية: مؤجلة للمرحلة التالية</li>
                <li>• لا توجد بيانات مالية وهمية في هذه الوحدة</li>
              </ul>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
