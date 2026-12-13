"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  RiAlertLine,
  RiArrowDownLine,
  RiArrowUpLine,
  RiDownload2Line,
  RiErrorWarningLine,
  RiExternalLinkLine,
  RiEyeLine,
  RiFileExcel2Line,
  RiFilePdf2Line,
  RiRefreshLine,
  RiSaveLine,
  RiSettings3Line,
  RiTableLine,
} from "@remixicon/react";
import { HrmDialog } from "@/components/hrm/HrmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectItem } from "@/components/ui/select";
import { buildPayrollSummarySheetModel, formatSummaryNumber } from "@/lib/payroll/summary-sheet-model";
import { cn } from "@/lib/utils";
import { PayrollSummarySheetTable } from "./PayrollSummarySheetTable";

function sanitizeDownloadBase(raw, fallback) {
  const cleaned = String(raw || "")
    .replace(/[\\/:*?"<>|\r\n\t\0]+/g, "_")
    .trim();
  return cleaned || fallback;
}

function downloadBlob(blob, filename) {
  if (typeof URL.createObjectURL !== "function") return;
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    if (typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(blobUrl);
    }
  }, 1000);
}

export function PayrollSummaryPdfPreviewDialog({
  open,
  onClose,
  payroll,
  year,
  month,
  initialFilter = null,
  canOperate = false,
  canExport = false,
  locked = false,
  onEditRow,
  onSavePeriodSettings,
}) {
  const mm = String(month).padStart(2, "0");
  const defaultTitle = `TJARUSCH_PAYROLL_${year}-${mm}-01`;

  const [viewMode, setViewMode] = useState("pdf");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportTitle, setReportTitle] = useState(defaultTitle);
  const [departmentOrder, setDepartmentOrder] = useState([]);
  const [selectedDepartments, setSelectedDepartments] = useState([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [sortBy, setSortBy] = useState("code");

  const [pdfBlob, setPdfBlob] = useState(null);
  const [pdfObjectUrl, setPdfObjectUrl] = useState("");
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [downloadingXlsx, setDownloadingXlsx] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState("");
  const [settingsError, setSettingsError] = useState("");

  const activeUrlRef = useRef("");

  const savedSettingsTitle = payroll?.workflow?.settings?.reportTitle ?? "";
  const savedSettingsOrder = payroll?.workflow?.settings?.departmentOrder;

  const baseDepartments = useMemo(() => {
    if (!payroll) return [];
    return buildPayrollSummarySheetModel(payroll, {
      departmentOrder: Array.isArray(savedSettingsOrder) ? savedSettingsOrder : undefined,
    }).departmentNames;
  }, [payroll, savedSettingsOrder]);

  useEffect(() => {
    if (!open || !payroll) return;
    const savedTitle = (payroll.workflow?.settings?.reportTitle || "").trim();
    setViewMode("pdf");
    setReportTitle(savedTitle || defaultTitle);
    setDepartmentOrder(baseDepartments);
    setSelectedDepartments(
      Array.isArray(initialFilter?.departments) ? initialFilter.departments : [],
    );
    setSelectedEmployeeId(initialFilter?.employeeId || "");
    setSortBy(initialFilter?.sortBy || "code");
    setSettingsOpen(false);
    setSettingsNotice("");
    setSettingsError("");
    setPdfError("");
  }, [open, year, month, defaultTitle, initialFilter]);

  // Keep departmentOrder synced if new departments appear after an employee edit while open
  useEffect(() => {
    if (!open || baseDepartments.length === 0) return;
    setDepartmentOrder((prev) => {
      if (prev.length === 0) return baseDepartments;
      const existingSet = new Set(prev);
      const missing = baseDepartments.filter((d) => !existingSet.has(d));
      return missing.length > 0 ? [...prev, ...missing] : prev;
    });
  }, [open, baseDepartments]);

  const sheetOptions = useMemo(() => ({
    ...(selectedDepartments.length > 0 ? { departments: selectedDepartments } : {}),
    ...(selectedEmployeeId ? { employeeId: selectedEmployeeId } : {}),
    sortBy,
    reportTitle: reportTitle.trim() || defaultTitle,
    ...(departmentOrder.length > 0 ? { departmentOrder } : {}),
  }), [selectedDepartments, selectedEmployeeId, sortBy, reportTitle, defaultTitle, departmentOrder]);

  const model = useMemo(() => {
    if (!payroll) return null;
    return buildPayrollSummarySheetModel(payroll, sheetOptions);
  }, [payroll, sheetOptions]);

  // Automatically fall back to sheet view if any target row is incomplete so user can inspect and fix it
  useEffect(() => {
    if (!open || !model) return;
    if (model.incompleteCount > 0) {
      setViewMode("sheet");
    } else if (!pdfError) {
      setViewMode((prev) => prev || "pdf");
    }
  }, [open, model?.incompleteCount]);

  // Fingerprint so edits made in PayrollEmployeeEditDialog automatically refresh the rendered PDF
  const payrollRevision = useMemo(() => {
    if (!payroll) return "";
    return JSON.stringify({
      gross: payroll.summary?.grossTotal ?? 0,
      net: payroll.summary?.netTotal ?? 0,
      cash: payroll.summary?.cashNetTotal ?? 0,
      blocking: payroll.summary?.blockingCount ?? 0,
      overrides: payroll.workflow?.overrides ?? {},
    });
  }, [payroll]);

  const queryParamsString = useMemo(() => {
    const qs = new URLSearchParams({
      year: String(year),
      month: String(month),
      sortBy,
    });
    if (selectedDepartments.length > 0) {
      qs.set("departments", selectedDepartments.join(","));
    }
    if (selectedEmployeeId) {
      qs.set("employeeId", selectedEmployeeId);
    }
    const cleanTitle = reportTitle.trim();
    if (cleanTitle && cleanTitle !== defaultTitle) {
      qs.set("reportTitle", cleanTitle);
    }
    if (departmentOrder.length > 0) {
      qs.set("departmentOrder", departmentOrder.join(","));
    }
    return qs.toString();
  }, [year, month, sortBy, selectedDepartments, selectedEmployeeId, reportTitle, defaultTitle, departmentOrder]);

  function revokeActiveUrl() {
    if (activeUrlRef.current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = "";
    }
  }

  useEffect(() => {
    if (!open || !canExport || !model || model.totalEmployees === 0 || model.incompleteCount > 0) {
      revokeActiveUrl();
      setPdfBlob(null);
      setPdfObjectUrl("");
      setPdfLoading(false);
      return;
    }

    const controller = new AbortController();
    setPdfLoading(true);
    setPdfError("");

    fetch(`/api/payroll?${queryParamsString}&format=summary-pdf&disposition=inline`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || "สร้างตัวอย่าง PDF ไม่สำเร็จ");
        }
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        revokeActiveUrl();
        setPdfBlob(blob);
        if (typeof URL.createObjectURL === "function") {
          const nextUrl = URL.createObjectURL(blob);
          activeUrlRef.current = nextUrl;
          setPdfObjectUrl(nextUrl);
        } else {
          setPdfObjectUrl("");
        }
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        revokeActiveUrl();
        setPdfBlob(null);
        setPdfObjectUrl("");
        setPdfError(error instanceof Error ? error.message : "สร้างตัวอย่าง PDF ไม่สำเร็จ");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setPdfLoading(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [open, canExport, queryParamsString, payrollRevision, reloadTick, model?.totalEmployees, model?.incompleteCount]);

  useEffect(() => {
    if (!open) {
      revokeActiveUrl();
      setPdfBlob(null);
      setPdfObjectUrl("");
    }
    return () => {
      revokeActiveUrl();
    };
  }, [open]);

  function moveDepartment(index, delta) {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= departmentOrder.length) return;
    setDepartmentOrder((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(nextIndex, 0, moved);
      return next;
    });
  }

  async function handleSaveSettings() {
    if (!onSavePeriodSettings) return;
    setSavingSettings(true);
    setSettingsError("");
    setSettingsNotice("");
    try {
      const ok = await onSavePeriodSettings({
        reportTitle: reportTitle.trim() || defaultTitle,
        departmentOrder,
      });
      if (ok) {
        setSettingsNotice("บันทึกหัวรายงานและลำดับแผนกสำหรับงวดนี้แล้ว");
      }
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : "บันทึกการตั้งค่าไม่สำเร็จ");
    } finally {
      setSavingSettings(false);
    }
  }

  function handleDownloadPdf() {
    if (!pdfBlob) return;
    const base = sanitizeDownloadBase(reportTitle, defaultTitle);
    downloadBlob(pdfBlob, `${base}.pdf`);
  }

  async function handleDownloadXlsx() {
    setDownloadingXlsx(true);
    setPdfError("");
    try {
      const response = await fetch(`/api/payroll?${queryParamsString}&format=summary-xlsx`, {
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "ส่งออกไฟล์ Excel ไม่สำเร็จ");
      }
      const base = sanitizeDownloadBase(reportTitle, defaultTitle);
      downloadBlob(await response.blob(), `${base}.xlsx`);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "ส่งออกไฟล์ Excel ไม่สำเร็จ");
    } finally {
      setDownloadingXlsx(false);
    }
  }

  function handleOpenInNewTab() {
    if (!pdfObjectUrl) return;
    window.open(pdfObjectUrl, "_blank", "noopener,noreferrer");
  }

  const canRenderPdf = Boolean(
    canExport && model && model.totalEmployees > 0 && model.incompleteCount === 0,
  );

  return (
    <HrmDialog
      open={open}
      onClose={onClose}
      size="lg"
      className="max-w-[96vw] xl:max-w-[1280px]"
      title="ตัวอย่างเอกสารใบสรุปจ่ายเงินเดือน (TJARUSCH)"
      description="ตรวจสอบความถูกต้องของหัวรายงาน ลำดับแผนก ยอดเงินสด และยอดจ่ายตรง Payroll ก่อนดาวน์โหลดหรือพิมพ์ PDF"
      footer={(
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {pdfObjectUrl ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                leadingIcon={RiExternalLinkLine}
                onClick={handleOpenInNewTab}
              >
                เปิดแท็บใหม่ / พิมพ์
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canExport ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leadingIcon={RiFileExcel2Line}
                  disabled={!canRenderPdf || downloadingXlsx}
                  onClick={handleDownloadXlsx}
                >
                  {downloadingXlsx ? "กำลังสร้าง XLSX…" : "ดาวน์โหลด Excel (.xlsx)"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  leadingIcon={RiDownload2Line}
                  disabled={!canRenderPdf || pdfLoading || !pdfBlob}
                  onClick={handleDownloadPdf}
                >
                  {pdfLoading ? "กำลังสร้าง PDF…" : "ดาวน์โหลด PDF"}
                </Button>
              </>
            ) : null}
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              ปิด
            </Button>
          </div>
        </div>
      )}
    >
      <div className="space-y-3 py-2">
        {/* Top toolbar: View switcher + summary strip + settings toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/30 px-3 py-2.5">
          <div
            role="group"
            aria-label="รูปแบบตัวอย่างเอกสาร"
            className="inline-flex rounded-md border border-border bg-background p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewMode("pdf")}
              aria-pressed={viewMode === "pdf"}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "pdf"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <RiFilePdf2Line className="size-3.5" aria-hidden="true" />
              ตัวอย่าง PDF จริง
            </button>
            <button
              type="button"
              onClick={() => setViewMode("sheet")}
              aria-pressed={viewMode === "sheet"}
              className={cn(
                "inline-flex min-h-8 items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "sheet"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <RiTableLine className="size-3.5" aria-hidden="true" />
              ตัวอย่างตาราง (คลิกเพื่อแก้ไข)
            </button>
          </div>

          {model ? (
            <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
              <span>
                พนักงาน: <strong className="text-foreground">{model.totalEmployees}</strong> คน
              </span>
              <span>
                รวมสุทธิ: <strong className="text-foreground">{formatSummaryNumber(model.grandTotalNetPay, true)}</strong>
              </span>
              <span className="text-status-danger">
                เงินสด: <strong>{formatSummaryNumber(model.cashDeductedTotal, true)}</strong>
              </span>
              <Badge color="warning" variant="caption" className="font-semibold">
                จ่ายตรง Payroll: {formatSummaryNumber(model.directPayrollTotal, true)}
              </Badge>
            </div>
          ) : null}

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant={settingsOpen ? "default" : "outline"}
              size="xs"
              leadingIcon={RiSettings3Line}
              onClick={() => setSettingsOpen((prev) => !prev)}
            >
              ตั้งค่าหัวรายงาน / ลำดับแผนก
            </Button>
          </div>
        </div>

        {/* Collapsible report title, sort, & department ordering panel */}
        {settingsOpen ? (
          <div className="space-y-3 rounded-md border border-border bg-card p-3.5">
            <div className="grid gap-3 md:grid-cols-2">
              <Input
                id="preview-report-title"
                label="ชื่อหัวเอกสาร (Title)"
                maxLength={120}
                value={reportTitle}
                onChange={setReportTitle}
                placeholder={defaultTitle}
              />
              <div className="grid gap-1.5">
                <label htmlFor="preview-sort-by" className="text-sm font-medium leading-none">
                  เรียงลำดับพนักงานในแผนก
                </label>
                <Select
                  id="preview-sort-by"
                  selectedKey={sortBy}
                  onSelectionChange={(val) => setSortBy(String(val))}
                >
                  <SelectItem id="code">รหัสพนักงาน</SelectItem>
                  <SelectItem id="name">ชื่อ - นามสกุล</SelectItem>
                </Select>
              </div>
            </div>

            {departmentOrder.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted-foreground">
                  ลำดับแผนกในเอกสาร (ใช้ลูกศรเพื่อเลื่อนขึ้น/ลง)
                </p>
                <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {departmentOrder.map((dept, idx) => (
                    <li
                      key={dept}
                      className="flex items-center justify-between gap-2 rounded-sm border border-border bg-muted/20 px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-medium text-foreground">
                        {idx + 1}. {dept}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-label={`เลื่อนแผนก ${dept} ขึ้น`}
                          disabled={idx === 0}
                          onClick={() => moveDepartment(idx, -1)}
                          className="h-6 w-6 p-0"
                        >
                          <RiArrowUpLine className="size-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-label={`เลื่อนแผนก ${dept} ลง`}
                          disabled={idx === departmentOrder.length - 1}
                          onClick={() => moveDepartment(idx, 1)}
                          className="h-6 w-6 p-0"
                        >
                          <RiArrowDownLine className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
              <div className="text-xs">
                {settingsError ? <span className="text-status-danger">{settingsError}</span> : null}
                {settingsNotice ? <span className="text-status-success">{settingsNotice}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setReportTitle(defaultTitle);
                    setDepartmentOrder(baseDepartments);
                  }}
                >
                  คืนค่าเริ่มต้น
                </Button>
                {canOperate && !locked && onSavePeriodSettings ? (
                  <Button
                    type="button"
                    size="xs"
                    leadingIcon={RiSaveLine}
                    disabled={savingSettings}
                    onClick={handleSaveSettings}
                  >
                    {savingSettings ? "กำลังบันทึก…" : "บันทึกการตั้งค่าเอกสารประจำงวด"}
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {/* Diagnostics: Incomplete rows block PDF export */}
        {model && model.incompleteCount > 0 ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-status-danger/30 bg-status-danger/10 px-3.5 py-2.5 text-xs text-status-danger"
          >
            <div className="flex items-start gap-2">
              <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p>
                พบพนักงานที่ยังข้อมูลไม่ครบจำนวน <strong>{model.incompleteCount} คน</strong> (เช่น ยังไม่ระบุวันทำงานของพนักงานรายวัน หรือไม่มีฐานเงินเดือน) จึงยังไม่สามารถสร้างไฟล์ PDF ได้ กรุณาคลิกที่แถวพนักงานในตัวอย่างตารางเพื่อเติมข้อมูลให้ครบ
              </p>
            </div>
            {viewMode !== "sheet" ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                leadingIcon={RiEyeLine}
                onClick={() => setViewMode("sheet")}
              >
                ดูและแก้ไขในตาราง
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Diagnostics: Unmapped incomes/deductions beyond the 10+2 sheet columns */}
        {model && model.unmappedRowCount > 0 ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-md border border-status-warning/30 bg-status-warning/10 px-3.5 py-2 text-xs text-status-warning"
          >
            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              หมายเหตุ: มีพนักงาน <strong>{model.unmappedRowCount} คน</strong> ที่มีรายการรายได้/รายหักอื่น (เช่น โบนัส เบี้ยขยัน ภาษี หรือกองทุนสำรองเลี้ยงชีพ) ซึ่งถูกรวมในยอด “รวมรายได้” และ “จ่ายเงินสุทธิ” แล้ว แม้แบบฟอร์มนี้จะไม่ได้แยกคอลัมน์เฉพาะให้
            </p>
          </div>
        ) : null}

        {/* Preview Stage */}
        {!canExport ? (
          <div className="rounded-md border border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground">
            บัญชีนี้ไม่มีสิทธิ์ส่งออกเอกสารใบสรุปจ่ายเงินเดือน
          </div>
        ) : viewMode === "pdf" && model && model.incompleteCount === 0 ? (
          <div className="space-y-2">
            {pdfLoading ? (
              <div className="flex h-[62vh] min-h-[420px] items-center justify-center rounded-md border border-border bg-muted/20 text-sm text-muted-foreground">
                กำลังสร้างตัวอย่าง PDF ใบสรุปจ่ายเงินเดือน…
              </div>
            ) : pdfError ? (
              <div
                role="alert"
                className="flex h-[50vh] min-h-[340px] flex-col items-center justify-center gap-3 rounded-md border border-status-danger/30 bg-status-danger/5 p-6 text-center"
              >
                <p className="text-sm font-medium text-status-danger">{pdfError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leadingIcon={RiRefreshLine}
                    onClick={() => setReloadTick((t) => t + 1)}
                  >
                    ลองสร้าง PDF ใหม่
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leadingIcon={RiTableLine}
                    onClick={() => setViewMode("sheet")}
                  >
                    สลับดูตัวอย่างตาราง
                  </Button>
                </div>
              </div>
            ) : pdfObjectUrl ? (
              <>
                <iframe
                  src={pdfObjectUrl}
                  title="ตัวอย่างไฟล์ PDF ใบสรุปจ่ายเงินเดือน"
                  className="h-[64vh] min-h-[440px] w-full rounded-md border border-border bg-muted/20"
                />
                <p className="text-center text-[11px] text-muted-foreground">
                  หากหน้าจออุปกรณ์ไม่แสดง PDF ในกรอบ สามารถกด “เปิดแท็บใหม่ / พิมพ์” หรือสลับดู “ตัวอย่างตาราง” ได้
                </p>
              </>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  สร้างไฟล์ PDF สำเร็จแล้ว (พร้อมดาวน์โหลด) — แสดงตัวอย่างตารางประกอบด้านล่าง:
                </p>
                <PayrollSummarySheetTable
                  model={model}
                  editable={canOperate && !locked}
                  onSelectEmployee={(employeeId) => {
                    const target = (payroll?.rows ?? []).find((r) => r.employeeId === employeeId);
                    if (target) onEditRow?.(target);
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          <PayrollSummarySheetTable
            model={model}
            editable={canOperate && !locked}
            onSelectEmployee={(employeeId) => {
              const target = (payroll?.rows ?? []).find((r) => r.employeeId === employeeId);
              if (target) onEditRow?.(target);
            }}
          />
        )}
      </div>
    </HrmDialog>
  );
}
