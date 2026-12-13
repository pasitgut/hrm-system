import { AssetInventoryModule } from "@/components/hrm/assets/AssetInventoryModule";
import { requirePageAccess } from "@/lib/auth/dal";

export default async function AssetInventoryPage() {
  await requirePageAccess("assets");
  return <AssetInventoryModule />;
}
