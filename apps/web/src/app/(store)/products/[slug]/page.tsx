import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { STYLES, galleryFor, getStyle, isLiveStyle } from "@/lib/catalog";
import ProductDetail from "./ProductDetail";
import ProductGallery from "./ProductGallery";

export function generateStaticParams() {
  return STYLES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({
  params,
}: PageProps<"/products/[slug]">): Promise<Metadata> {
  const style = getStyle((await params).slug);
  return { title: style ? `${style.name} | Eswear` : "Not found | Eswear" };
}

export default async function ProductPage({ params }: PageProps<"/products/[slug]">) {
  const { slug } = await params;
  const style = getStyle(slug);
  if (!style) notFound();
  // Styles that aren't on sale right now (old links, past orders) go to the one that is.
  if (!isLiveStyle(slug)) redirect(`/products/${STYLES[0]!.slug}`);

  return (
    <div className="mx-auto grid max-w-[1440px] gap-10 px-6 pb-24 pt-6 md:px-14 lg:grid-cols-[1.15fr_1fr] lg:gap-12">
      {/* Color/size/plan come from the query string, read on the client.
          ProductDetail renders both grid columns: the gallery follows the chosen color. */}
      <Suspense fallback={<ProductGallery images={galleryFor("black")} />}>
        <ProductDetail key={slug} style={style} />
      </Suspense>
    </div>
  );
}
