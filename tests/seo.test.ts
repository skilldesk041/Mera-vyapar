import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, describe, it } from "node:test";
import robots from "../src/app/robots";
import sitemap from "../src/app/sitemap";
import { getDb } from "../src/lib/db";
import {
  buildPageMetadata,
  deleteSeoRedirect,
  getBlogPostBySlug,
  GOOGLE_SITE_VERIFICATION_TOKEN,
  runAutomatedSeoAudit,
  saveSeoBlogPost,
  saveSeoPageMeta,
  saveSeoRedirect,
} from "../src/lib/seo-engine";

describe("Mera Vyapar Enterprise SEO Architecture", () => {
  const db = getDb();
  const suffix = crypto.randomUUID().slice(0, 6);
  const actor = `seo.${suffix}@meravyapar.in`;
  const testBlogSlug = `seo-test-guide-${suffix}`;
  const testSource = `/old-seo-${suffix}`;

  after(() => {
    db.prepare("DELETE FROM seo_blog_posts WHERE slug = ?").run(testBlogSlug);
    db.prepare("DELETE FROM seo_redirects WHERE source_path = ?").run(testSource);
    db.prepare("DELETE FROM saas_platform_audit_logs WHERE actor_email = ?").run(actor);
  });

  it("preserves exact Google Search Console verification token", () => {
    assert.equal(
      GOOGLE_SITE_VERIFICATION_TOKEN,
      "zZHJ9sQqwYwYL1UpsI5ZZK3dUZlBoomo5LdBR7KVJd8"
    );
  });

  it("generates unique metadata, canonicals, and hreflang annotations", () => {
    const home = buildPageMetadata("/");
    const gst = buildPageMetadata("/gst-billing-software");
    assert.notEqual(home.description, gst.description);
    assert.ok(String(home.alternates?.canonical).endsWith("/"));
    assert.ok(String(gst.alternates?.canonical).endsWith("/gst-billing-software"));
    assert.ok(home.alternates?.languages?.["hi-IN"]?.toString().endsWith("/hi"));
  });

  it("reflects Super Admin SEO edits immediately in live page metadata", () => {
    const original = buildPageMetadata("/pricing");
    const customTitle = `Custom Pricing Title ${suffix} | Mera Vyapar`;

    saveSeoPageMeta(actor, {
      slug: "/pricing",
      title: customTitle,
      description: String(original.description),
    });

    const updated = buildPageMetadata("/pricing");
    assert.deepEqual(updated.title, { absolute: customTitle });

    // Restore original title
    saveSeoPageMeta(actor, {
      slug: "/pricing",
      title: typeof original.title === "object" && original.title && "absolute" in original.title
        ? original.title.absolute : String(original.title),
      description: String(original.description),
    });
  });

  it("builds sitemap with public pages and excludes private routes", () => {
    const entries = sitemap();
    const urls = entries.map((e) => e.url);
    assert.ok(urls.some((u) => u.endsWith("/gst-billing-software")));
    assert.ok(urls.some((u) => u.endsWith("/hi")));
    const pathnames = urls.map((u) => new URL(u).pathname);
    assert.equal(
      pathnames.some(
        (p) =>
          p.startsWith("/dashboard") ||
          p === "/su" ||
          p.startsWith("/su/") ||
          p === "/login" ||
          p.startsWith("/api")
      ),
      false
    );
  });

  it("configures robots.txt for production and protects staging", () => {
    const prod = robots();
    assert.ok(typeof prod.sitemap === "string" && prod.sitemap.endsWith("/sitemap.xml"));

    const prev = process.env.SEO_NOINDEX;
    process.env.SEO_NOINDEX = "1";
    try {
      const staging = robots();
      const firstRule = Array.isArray(staging.rules) ? staging.rules[0] : staging.rules;
      assert.equal(firstRule.disallow, "/");
    } finally {
      if (prev === undefined) delete process.env.SEO_NOINDEX;
      else process.env.SEO_NOINDEX = prev;
    }
  });

  it("passes automated SEO audit with zero critical or high issues", () => {
    const audit = runAutomatedSeoAudit();
    assert.ok(audit.totalPages >= 25);
    assert.equal(audit.criticalCount, 0);
    assert.equal(audit.highCount, 0);
  });

  it("supports blog CMS publishing and 301 redirect management", () => {
    saveSeoBlogPost(actor, {
      slug: testBlogSlug,
      title: `Test Guide ${suffix}`,
      excerpt: "Test excerpt",
      content_md: "## Heading\n\nBody text.",
      status: "published",
    });

    const post = getBlogPostBySlug(testBlogSlug);
    assert.ok(post);
    assert.equal(post.title, `Test Guide ${suffix}`);

    saveSeoRedirect(actor, {
      source_path: testSource,
      target_path: "/billing-software",
      status_code: 301,
    });
    const redRow = db
      .prepare("SELECT id FROM seo_redirects WHERE source_path = ?")
      .get(testSource) as { id: string } | undefined;
    assert.ok(redRow);
    deleteSeoRedirect(actor, redRow.id);
  });
});
