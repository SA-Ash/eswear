import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import PDFDocument from "pdfkit";
import {
  ErrorCode,
  type Faq,
  type LabReport,
  type LabResult,
  type SearchResult,
  type Tip,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { StorageService } from "../../infra/storage/storage.types";
import { CatalogCache } from "../catalog/catalog-cache.service";
import { CatalogService } from "../catalog/catalog.service";
import { UsersService } from "../users/users.service";
import { RETIRED_FAQS, SEED_FAQS, SEED_LAB_RESULTS, SEED_TIPS } from "./content.seed";
import {
  FaqDoc,
  type FaqRecord,
  LabReportDoc,
  type LabReportRecord,
  LabResultDoc,
  TipDoc,
  type TipRecord,
} from "./content.schema";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tips, FAQs, lab data (T18) and site search. Content is seeded (scripts/seed-content) until there's a CMS. */
@Injectable()
export class ContentService {
  constructor(
    @InjectModel(TipDoc.name) private readonly tips: Model<TipDoc>,
    @InjectModel(FaqDoc.name) private readonly faqs: Model<FaqDoc>,
    @InjectModel(LabResultDoc.name) private readonly results: Model<LabResultDoc>,
    @InjectModel(LabReportDoc.name) private readonly reports: Model<LabReportDoc>,
    private readonly users: UsersService,
    private readonly storage: StorageService,
    private readonly cache: CatalogCache,
    private readonly catalog: CatalogService,
  ) {}

  /** Featured first, then in order. `saved` (signed in) limits to the user's saved tips. */
  async listTips(
    userId: string | undefined,
    q: { category?: TipCategoryLike; saved?: boolean },
  ): Promise<Tip[]> {
    const saved = userId ? await this.users.savedTipIds(userId) : [];
    const filter: Record<string, unknown> = { published: true };
    if (q.category) filter.category = q.category;
    if (q.saved) filter._id = { $in: saved.map((id) => new Types.ObjectId(id)) };
    const rows = await this.tips.find(filter).sort({ featured: -1, order: 1 }).lean<TipRecord[]>();
    return rows.map((t) => toTip(t, saved));
  }

  async tip(slug: string, userId?: string): Promise<Tip> {
    const t = await this.tips.findOne({ slug, published: true }).lean<TipRecord>();
    if (!t) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Tip not found");
    return toTip(t, userId ? await this.users.savedTipIds(userId) : []);
  }

  /** Save by id or slug. */
  async saveTip(userId: string, idOrSlug: string, saved: boolean): Promise<Tip> {
    const t = await this.tips
      .findOne(Types.ObjectId.isValid(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug })
      .lean<TipRecord>();
    if (!t) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Tip not found");
    await this.users.setTipSaved(userId, t._id, saved);
    return toTip(t, await this.users.savedTipIds(userId));
  }

  listFaqs(page: "science" | "general"): Promise<Faq[]> {
    return this.cache.wrap(`faqs:${page}`, async () =>
      (await this.faqs.find({ page }).sort({ order: 1 }).lean<FaqRecord[]>()).map((f) => ({
        id: f._id.toString(),
        page: f.page,
        question: f.question,
        answer: f.answer,
      })),
    );
  }

  labResults(): Promise<LabResult[]> {
    return this.cache.wrap("lab-results", async () =>
      (await this.results.find().sort({ condition: 1, order: 1 }).lean()).map(
        ({ band, frequencyLabel, attenuationDb, blockedPct, condition }) => ({
          band,
          frequencyLabel,
          attenuationDb,
          blockedPct,
          condition,
        }),
      ),
    );
  }

  async labReports(): Promise<LabReport[]> {
    const rows = await this.reports.find().sort({ publishedAt: -1 }).lean<LabReportRecord[]>();
    return rows.map((r) => ({
      id: r._id.toString(),
      title: r.title,
      standard: r.standard,
      lab: r.lab,
      publishedAt: r.publishedAt.toISOString(),
    }));
  }

  /** Signed (10 min) link to a report PDF. */
  async labReportUrl(id: string): Promise<{ url: string; title: string }> {
    const r = Types.ObjectId.isValid(id) ? await this.reports.findById(id).lean<LabReportRecord>() : null;
    if (!r) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Report not found");
    return { url: await this.storage.signedGetUrl(r.fileKey, 600), title: r.title };
  }

  /**
   * Header search: products, tips and FAQs. MongoDB `$text` (stemmed words),
   * with a prefix match fallback for partial words ("box", "nav").
   */
  async search(q: string): Promise<SearchResult> {
    const text = { $text: { $search: q } };
    const byScore = { score: { $meta: "textScore" } } as const;
    const products = await this.catalog.searchProducts(q);
    let [tips, faqs] = await Promise.all([
      this.tips
        .find({ ...text, published: true }, byScore)
        .sort(byScore)
        .limit(5)
        .lean<TipRecord[]>(),
      this.faqs.find(text, byScore).sort(byScore).limit(5).lean<FaqRecord[]>(),
    ]);
    if (!tips.length && !faqs.length) {
      const words = q
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => new RegExp(`\\b${escapeRegex(w)}`, "i"));
      const all = (fields: string[]) => ({
        $and: words.map((re) => ({ $or: fields.map((f) => ({ [f]: re })) })),
      });
      [tips, faqs] = await Promise.all([
        this.tips
          .find({ published: true, ...all(["title", "summary"]) })
          .limit(5)
          .lean<TipRecord[]>(),
        this.faqs
          .find(all(["question", "answer"]))
          .limit(5)
          .lean<FaqRecord[]>(),
      ]);
    }
    const colorWords = q.toLowerCase().split(/\s+/);
    return {
      q,
      products: products.map((p) => {
        const color = p.colors.find((c) => colorWords.includes(c.name.toLowerCase()));
        return {
          slug: p.slug,
          name: p.name,
          inseam: p.inseam ?? null,
          colors: p.colors.map((c) => c.id),
          href: `/products/${p.slug}${color ? `?color=${color.id}` : ""}`,
        };
      }),
      tips: tips.map((t) => ({ slug: t.slug, title: t.title, summary: t.summary })),
      faqs: faqs.map((f) => ({ id: f._id.toString(), question: f.question, answer: f.answer, page: f.page })),
    };
  }

  /** Idempotent: upserts by slug / question / band; creates a placeholder lab report once. */
  async seed(): Promise<{ tips: number; faqs: number; results: number; reports: number }> {
    for (const t of SEED_TIPS) await this.tips.updateOne({ slug: t.slug }, { $set: t }, { upsert: true });
    // FAQs the storefront no longer offers (the 60-night trial ended with returns).
    await this.faqs.deleteMany({ question: { $in: RETIRED_FAQS } });
    for (const f of SEED_FAQS)
      await this.faqs.updateOne({ page: f.page, question: f.question }, { $set: f }, { upsert: true });
    // Rows from an older report (other frequencies) are dropped.
    await this.results.deleteMany({
      frequencyLabel: { $nin: SEED_LAB_RESULTS.map((r) => r.frequencyLabel) },
    });
    for (const r of SEED_LAB_RESULTS) {
      await this.results.updateOne(
        { frequencyLabel: r.frequencyLabel, condition: r.condition },
        { $set: r },
        { upsert: true },
      );
    }
    if (!(await this.reports.exists({}))) {
      const key = "lab-reports/rf-shielding-placeholder.pdf";
      await this.storage.put(key, await placeholderReport(), "application/pdf");
      await this.reports.create({
        title: "RF shielding effectiveness (placeholder)",
        standard: "ASTM D4935",
        lab: "To be confirmed",
        fileKey: key,
        publishedAt: new Date(),
      });
    }
    await this.cache.invalidate();
    return {
      tips: await this.tips.countDocuments(),
      faqs: await this.faqs.countDocuments(),
      results: await this.results.countDocuments(),
      reports: await this.reports.countDocuments(),
    };
  }
}

type TipCategoryLike = "at_work" | "at_night" | "on_the_move";

function toTip(t: TipRecord, saved: string[]): Tip {
  return {
    id: t._id.toString(),
    slug: t.slug,
    title: t.title,
    summary: t.summary,
    body: t.body,
    category: t.category,
    readMinutes: t.readMinutes,
    featured: t.featured,
    saved: saved.includes(t._id.toString()),
  };
}

/** Until the lab's report arrives (decisions.md §6). */
function placeholderReport(): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 56 });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.fontSize(18).text("SWEAR · RF shielding effectiveness");
  doc
    .moveDown()
    .fontSize(11)
    .text("Placeholder: the independent lab report (ASTM D4935) will replace this document.");
  doc.end();
  return done;
}
