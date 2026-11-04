import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { STYLES, galleryFor, getStyle, isLiveStyle, type LiveProduct, type Style } from "@/lib/catalog";
import { getLiveProducts } from "@/lib/catalog-server";
import ProductDetail from "./ProductDetail";
import ProductGallery from "./ProductGallery";

/** Products on sale (from the API), or the built-in ones when it can't be reached (e.g. at build time). */
export async function generateStaticParams() {
  const live = await getLiveProducts();
  return (live.length ? live : STYLES).map((s) => ({ slug: s.slug }));
}

async function resolve(slug: string): Promise<{ style?: Style; product?: LiveProduct; redirectTo?: string }> {
  const live = await getLiveProducts();
  if (live.length) {
    const product = live.find((p) => p.slug === slug);
    if (product) {
      const { name, inseam, description } = product;
      return { style: { slug, name, inseam, description }, product };
    }
    // Hidden / old styles (old links, past orders) go to what's on sale.
    return getStyle(slug) ? { redirectTo: `/shop/${live[0]!.slug}` } : {};
  }
  const style = getStyle(slug);
  if (style && !isLiveStyle(slug)) return { redirectTo: `/shop/${STYLES[0]!.slug}` };
  return { style };
}

export async function generateMetadata({ params }: PageProps<"/shop/[slug]">): Promise<Metadata> {
  const { style } = await resolve((await params).slug);
  return { title: style ? `${style.name} | Eswear` : "Not found | Eswear" };
}

export default function ProductPage({ params }: PageProps<"/shop/[slug]">) {
  return (
    <div className="mx-auto grid max-w-[1440px] gap-10 px-6 pb-24 pt-6 md:px-14 lg:grid-cols-[1.15fr_1fr] lg:gap-12">
      {/* Color/size/plan come from the query string, read on the client.
          ProductDetail renders both grid columns: the gallery follows the chosen color. */}
      <Suspense fallback={<ProductGallery images={galleryFor("black")} />}>
        <Product params={params} />
      </Suspense>
    </div>
  );
}

async function Product({ params }: { params: PageProps<"/shop/[slug]">["params"] }) {
  const { slug } = await params;
  const { style, product, redirectTo } = await resolve(slug);
  if (redirectTo) redirect(redirectTo);
  if (!style) notFound();
  return <ProductDetail key={slug} style={style} product={product ?? null} />;
}
