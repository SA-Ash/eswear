import AnnouncementBar from "@/components/AnnouncementBar";
import CatalogBoot from "@/components/CatalogBoot";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import { getLiveProducts } from "@/lib/catalog-server";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  // Products as set in the admin portal (cached; [] → built-in catalog).
  const products = await getLiveProducts();
  return (
    <CatalogBoot products={products}>
      <AnnouncementBar />
      <Header />
      <main className="flex-1">{children}</main>
      <Footer />
    </CatalogBoot>
  );
}
