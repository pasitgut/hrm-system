"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { RiAddLine, RiArrowLeftLine, RiPencilLine, RiSearchLine } from "@remixicon/react";
import { PageHeader } from "@/components/hrm/PageHeader";
import { useHrmRole } from "@/components/hrm/HrmShell";
import { canManageAssets } from "@/lib/auth/permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const STATUS_LABELS = {
  available: "ว่างพร้อมยืม",
  borrowed: "ถูกยืมอยู่",
  maintenance: "ซ่อมบำรุง",
  retired: "ปลดประจำการ",
};

const STATUS_VARIANTS = {
  available: "success",
  borrowed: "warning",
  maintenance: "neutral",
  retired: "danger",
};

async function fetchJson(path, init) {
  const response = await fetch(path, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "ดำเนินการไม่สำเร็จ");
  return payload;
}

export function AssetInventoryModule() {
  const { permissions = [] } = useHrmRole() || {};
  const manager = canManageAssets(permissions);
  const [assets, setAssets] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [retireTarget, setRetireTarget] = useState(null);
  const [form, setForm] = useState({ name: "", categoryId: "", serialNumber: "", notes: "", status: "available" });
  const [newCategoryName, setNewCategoryName] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (categoryFilter !== "all") params.set("categoryId", categoryFilter);
      if (query.trim()) params.set("search", query.trim());
      const [assetPayload, categoryPayload] = await Promise.all([
        fetchJson(`/api/asset-inventory${params.toString() ? `?${params}` : ""}`),
        fetchJson("/api/asset-categories"),
      ]);
      setAssets(assetPayload.items || []);
      setCategories(categoryPayload.items || []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "โหลดคลังทรัพย์สินไม่สำเร็จ");
    } finally {
      setLoading(false);
    }
  }, [query, statusFilter, categoryFilter]);

  useEffect(() => { void refresh(); }, [refresh]);

  const counts = useMemo(() => ({
    all: assets.length,
    available: assets.filter((a) => a.status === "available").length,
    borrowed: assets.filter((a) => a.status === "borrowed").length,
    maintenance: assets.filter((a) => a.status === "maintenance").length,
  }), [assets]);

  function openCreate() {
    setEditing(null);
    setFormError("");
    setForm({ name: "", categoryId: "", serialNumber: "", notes: "", status: "available" });
    setFormOpen(true);
  }

  function openEdit(asset) {
    setEditing(asset);
    setFormError("");
    setForm({
      name: asset.name,
      categoryId: asset.categoryId ?? "",
      serialNumber: asset.serialNumber ?? "",
      notes: asset.notes ?? "",
      status: asset.status,
    });
    setFormOpen(true);
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      if (editing) {
        await fetchJson(`/api/asset-inventory/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name,
            categoryId: form.categoryId || null,
            serialNumber: form.serialNumber.trim() || null,
            notes: form.notes,
            status: form.status,
          }),
        });
        setNotice(`บันทึกทรัพย์สิน "${form.name}" แล้ว`);
      } else {
        await fetchJson("/api/asset-inventory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name,
            categoryId: form.categoryId || null,
            serialNumber: form.serialNumber.trim() || null,
            notes: form.notes,
          }),
        });
        setNotice(`เพิ่มทรัพย์สิน "${form.name}" เข้าคลังแล้ว`);
      }
      setFormOpen(false);
      await refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  async function addCategory(event) {
    event.preventDefault();
    const name = newCategoryName.trim();
    if (!name) return;
    setFormError("");
    try {
      await fetchJson("/api/asset-categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      setNewCategoryName("");
      await refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "เพิ่มหมวดหมู่ไม่สำเร็จ");
    }
  }

  async function retireAsset() {
    if (!retireTarget) return;
    setSaving(true);
    try {
      await fetchJson(`/api/asset-inventory/${retireTarget.id}`, { method: "DELETE" });
      setNotice(`ปลดประจำการทรัพย์สิน "${retireTarget.name}" แล้ว`);
      setRetireTarget(null);
      await refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "ปลดประจำการไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="hrm-page">
      <PageHeader
        eyebrow="ทรัพย์สิน · คลังทรัพย์สิน"
        title="คลังทรัพย์สิน"
        description="รายการทรัพย์สินประจำบริษัทที่ยืมได้ — คำขอยืมที่ผูกกับรายการในคลังจะตัดสถานะอัตโนมัติเมื่ออนุมัติและคืน"
        actions={<>
          <Button asChild variant="outline"><Link href="/assets"><RiArrowLeftLine aria-hidden="true" />กลับหน้าคำขอยืม</Link></Button>
          {manager ? <Button leadingIcon={RiAddLine} onClick={openCreate}>เพิ่มทรัพย์สิน</Button> : null}
        </>}
      />

      {notice ? <p role="status" className="rounded-md border border-status-success/20 bg-status-success/5 px-4 py-3 text-sm text-status-success">{notice}</p> : null}
      {loadError ? <p role="alert" className="text-sm text-status-danger">{loadError}</p> : null}
      {formError ? <p role="alert" className="text-sm text-status-danger">{formError}</p> : null}

      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground" aria-label="สรุปสถานะคลัง">
        <span>ทั้งหมด <strong className="text-foreground">{counts.all}</strong></span>
        <span>ว่างพร้อมยืม <strong className="text-foreground">{counts.available}</strong></span>
        <span>ถูกยืมอยู่ <strong className="text-foreground">{counts.borrowed}</strong></span>
        <span>ซ่อมบำรุง <strong className="text-foreground">{counts.maintenance}</strong></span>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          aria-label="ค้นหาทรัพย์สิน"
          placeholder="ค้นหาชื่อหรือหมายเลขครุภัณฑ์"
          value={query}
          onChange={setQuery}
          leadingIcon={RiSearchLine}
          className="min-w-0 flex-1"
        />
        <label className="grid gap-1.5 sm:w-48">
          <span className="text-xs text-muted-foreground">สถานะ</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.currentTarget.value)} className="min-h-10 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="all">ทุกสถานะ</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 sm:w-48">
          <span className="text-xs text-muted-foreground">หมวดหมู่</span>
          <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.currentTarget.value)} className="min-h-10 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="all">ทุกหมวดหมู่</option>
            {categories.filter((c) => c.isActive).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
      </div>

      {manager ? (
        <form onSubmit={addCategory} className="flex flex-wrap items-end gap-2">
          <Input label="หมวดหมู่ใหม่" value={newCategoryName} onChange={setNewCategoryName} placeholder="เช่น โน้ตบุ๊ก" className="min-w-0 flex-1 sm:max-w-xs" />
          <Button type="submit" variant="outline" size="sm" disabled={!newCategoryName.trim()}>เพิ่มหมวดหมู่</Button>
        </form>
      ) : null}

      {loading ? (
        <p className="p-8 text-center text-sm text-muted-foreground">กำลังโหลดคลังทรัพย์สิน…</p>
      ) : assets.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ชื่อทรัพย์สิน</TableHead>
              <TableHead>หมวดหมู่</TableHead>
              <TableHead>หมายเลขครุภัณฑ์</TableHead>
              <TableHead>สถานะ</TableHead>
              {manager ? <TableHead className="text-right">จัดการ</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {assets.map((asset) => (
              <TableRow key={asset.id}>
                <TableCell className="font-medium">{asset.name}</TableCell>
                <TableCell>{asset.categoryName || "—"}</TableCell>
                <TableCell className="tabular-nums">{asset.serialNumber || "—"}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANTS[asset.status] ?? "neutral"}>{STATUS_LABELS[asset.status] ?? asset.status}</Badge>
                  {asset.status === "borrowed" && asset.currentRequestId ? (
                    <span className="block text-xs text-muted-foreground">คำขอ {asset.currentRequestId.slice(0, 8)}</span>
                  ) : null}
                </TableCell>
                {manager ? (
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button type="button" size="xs" variant="ghost" leadingIcon={RiPencilLine} onClick={() => openEdit(asset)}>แก้ไข</Button>
                      {asset.status !== "retired" && asset.status !== "borrowed" ? (
                        <Button type="button" size="xs" variant="ghost" onClick={() => setRetireTarget(asset)}>ปลดประจำการ</Button>
                      ) : null}
                    </div>
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className="grid min-h-36 place-content-center gap-1 rounded-md border border-border bg-card px-4 text-center">
          <p className="text-sm font-medium">ยังไม่มีทรัพย์สินในคลังตามเงื่อนไขนี้</p>
          <p className="text-xs text-muted-foreground">{manager ? "เพิ่มทรัพย์สินชิ้นแรกเพื่อให้พนักงานเลือกยืมจากคลังได้" : "ทรัพย์สินที่ว่างพร้อมยืมจะแสดงที่นี่"}</p>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <form onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{editing ? "แก้ไขทรัพย์สิน" : "เพิ่มทรัพย์สินเข้าคลัง"}</DialogTitle>
            </DialogHeader>
            <Input label="ชื่อทรัพย์สิน" value={form.name} onChange={(value) => setForm((c) => ({ ...c, name: value }))} placeholder="เช่น โน้ตบุ๊ก Dell Latitude 5440" isRequired />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5">
                <span className="text-sm font-medium">หมวดหมู่</span>
                <select value={form.categoryId} onChange={(event) => setForm((c) => ({ ...c, categoryId: event.currentTarget.value }))} className="min-h-10 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">ไม่ระบุหมวดหมู่</option>
                  {categories.filter((c) => c.isActive || c.id === form.categoryId).map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
              </label>
              <Input label="หมายเลขครุภัณฑ์ (Serial)" value={form.serialNumber} onChange={(value) => setForm((c) => ({ ...c, serialNumber: value }))} placeholder="ไม่บังคับ" />
            </div>
            {editing ? (
              <label className="grid gap-1.5">
                <span className="text-sm font-medium">สถานะ</span>
                <select value={form.status} onChange={(event) => setForm((c) => ({ ...c, status: event.currentTarget.value }))} className="min-h-10 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {Object.entries(STATUS_LABELS).filter(([value]) => value !== "borrowed").map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                {form.status === "borrowed" ? <span className="text-xs text-muted-foreground">ทรัพย์สินกำลังถูกยืมอยู่ เปลี่ยนสถานะได้หลังคืนทรัพย์สินเท่านั้น</span> : null}
              </label>
            ) : null}
            <Input label="หมายเหตุ" value={form.notes} onChange={(value) => setForm((c) => ({ ...c, notes: value }))} placeholder="เช่น สภาพ 98% แบตเตอรี่ดี" />
            {formError ? <p role="alert" className="text-sm text-status-danger">{formError}</p> : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setFormOpen(false)}>ยกเลิก</Button>
              <Button type="submit" disabled={saving || !form.name.trim()}>{saving ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มเข้าคลัง"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={retireTarget !== null}
        onOpenChange={(open) => { if (!open) setRetireTarget(null); }}
        title="ปลดประจำการทรัพย์สินนี้?"
        description={retireTarget ? `"${retireTarget.name}" จะถูกตัดออกจากรายการพร้อมยืม (ข้อมูลคำขอยืมย้อนหลังยังอยู่ครบ)` : undefined}
        confirmLabel="ปลดประจำการ"
        pending={saving}
        onConfirm={() => void retireAsset()}
      />
    </div>
  );
}
