import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db, resetDb } from "@/tests/setup/db";
import { createEmployee } from "@/tests/setup/factories";
import { serializeAssetItems } from "@/asset-borrowing/domain/asset";
import { assetCategories, assets } from "@/lib/db/schema";
import { DrizzleAssetRepository } from "./DrizzleAssetRepository";

beforeEach(resetDb);
afterAll(closeDb);

async function setupInventory() {
  const [category] = await db.insert(assetCategories).values({ name: "โน้ตบุ๊ก" }).returning();
  const [asset] = await db
    .insert(assets)
    .values({ name: "โน้ตบุ๊ก Dell 5440", categoryId: category.id, serialNumber: "SN-001" })
    .returning();
  const borrower = await createEmployee();
  const manager = await createEmployee();
  return { category, asset, borrower, manager };
}

function createInput(borrower: Awaited<ReturnType<typeof createEmployee>>, assetId: string) {
  return {
    id: crypto.randomUUID(),
    borrowerEmployeeId: borrower.id,
    employeeCode: borrower.code ?? "",
    employeeName: `${borrower.firstName} ${borrower.lastName}`,
    department: "ออฟฟิศ",
    position: "เจ้าหน้าที่",
    formDate: new Date(),
    fromDate: new Date(),
    toDate: null,
    reason: "ใช้งานหน้างาน",
    remarks: "",
    items: serializeAssetItems([{ name: "โน้ตบุ๊ก Dell 5440", quantity: 1, note: "Serial: SN-001", assetId }]),
    imageUrl: "",
    additionalImages: [] as string[],
  };
}

describe("asset inventory lifecycle (DrizzleAssetRepository)", () => {
  it("marks the unit borrowed on approval and available again on return", async () => {
    const { asset, borrower, manager } = await setupInventory();
    const repo = new DrizzleAssetRepository(manager.id, "ผู้จัดการ");

    const created = await repo.create(createInput(borrower, asset.id) as never);
    expect(created.status).toBe("pending");

    let [current] = await db.select().from(assets).where(eq(assets.id, asset.id));
    expect(current.status).toBe("available");

    await repo.transition({
      id: created.id,
      status: "approved",
      actorName: "ผู้จัดการ",
      approvedBorrowDate: new Date(),
    } as never);
    [current] = await db.select().from(assets).where(eq(assets.id, asset.id));
    expect(current.status).toBe("borrowed");
    expect(current.currentRequestId).toBe(created.id);

    await repo.transition({ id: created.id, status: "returnPending", actorName: borrower.firstName } as never);
    await repo.transition({
      id: created.id,
      status: "returned",
      actorName: "ผู้จัดการ",
      returnInspector: "ผู้จัดการ",
      approvedReturnBy: "ผู้จัดการ",
      returnInspection: "สภาพปกติ ไม่มีตำหนิ",
    } as never);

    [current] = await db.select().from(assets).where(eq(assets.id, asset.id));
    expect(current.status).toBe("available");
    expect(current.currentRequestId).toBeNull();
  });

  it("rejects approving a second request for a unit that is already borrowed", async () => {
    const { asset, borrower, manager } = await setupInventory();
    const repo = new DrizzleAssetRepository(manager.id, "ผู้จัดการ");

    const first = await repo.create(createInput(borrower, asset.id) as never);
    const second = await repo.create(createInput(borrower, asset.id) as never);

    await repo.transition({
      id: first.id,
      status: "approved",
      actorName: "ผู้จัดการ",
      approvedBorrowDate: new Date(),
    } as never);

    await expect(
      repo.transition({
        id: second.id,
        status: "approved",
        actorName: "ผู้จัดการ",
        approvedBorrowDate: new Date(),
      } as never),
    ).rejects.toThrow("ไม่ว่างให้ยืม");
  });

  it("rejects quantity greater than 1 for inventory-linked lines", async () => {
    const { asset, borrower, manager } = await setupInventory();
    const repo = new DrizzleAssetRepository(manager.id, "ผู้จัดการ");
    const input = createInput(borrower, asset.id) as never as Record<string, unknown>;
    input.items = serializeAssetItems([
      { name: "โน้ตบุ๊ก Dell 5440", quantity: 2, note: "", assetId: asset.id },
    ]);
    await expect(repo.create(input as never)).rejects.toThrow("1 ชิ้นต่อรายการ");
  });
});
