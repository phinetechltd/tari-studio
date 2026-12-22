import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { ATTACHMENT_RULES } from "@/lib/studio-routing";

import manifest from "./manifest";

const PUBLIC = path.join(__dirname, "../../public");
const exists = (src: string) => existsSync(path.join(PUBLIC, src.split("?")[0]!));

describe("web app manifest", () => {
  const m = manifest();

  it("installs as a standalone app that starts inside its scope", () => {
    assert.equal(m.id, "/app");
    assert.equal(m.display, "standalone");
    assert.equal(m.scope, "/");
    assert.ok(m.start_url?.startsWith("/app"));
    assert.ok(m.short_name && m.short_name.length <= 12, "fits under a home-screen icon");
  });

  it("has plain and maskable icons at 192 and 512, and every file exists", () => {
    const icons = m.icons ?? [];
    for (const purpose of ["any", "maskable"] as const) {
      for (const size of ["192x192", "512x512"]) {
        assert.ok(icons.some((i) => i.purpose === purpose && i.sizes === size), `${purpose} ${size}`);
      }
    }
    for (const icon of icons) assert.ok(exists(icon.src), `${icon.src} is in public/`);
  });

  it("shortcuts point at real screens and their icons exist", () => {
    assert.ok((m.shortcuts ?? []).length >= 3);
    for (const s of m.shortcuts ?? []) {
      assert.ok(s.url.startsWith("/"), s.url);
      for (const icon of s.icons ?? []) assert.ok(exists(icon.src), icon.src);
    }
  });

  it("accepts every file type the Studio takes, posted to the share target", () => {
    const target = m.share_target!;
    assert.equal(target.action, "/share-target");
    assert.equal(target.method, "POST");
    assert.equal(target.enctype, "multipart/form-data");
    const files = Array.isArray(target.params.files) ? target.params.files : [target.params.files!];
    assert.equal(files[0]!.name, "media", "the field public/sw.js reads");
    const accept = files.flatMap((f) => (Array.isArray(f.accept) ? f.accept : [f.accept]));
    for (const type of [...ATTACHMENT_RULES.IMAGE.types, ...ATTACHMENT_RULES.VIDEO.types, ...ATTACHMENT_RULES.AUDIO.types]) {
      assert.ok(accept.includes(type), type);
    }
  });

  it("has narrow and wide screenshots for the install dialog", () => {
    const shots = m.screenshots ?? [];
    assert.ok(shots.some((s) => s.form_factor === "narrow"));
    assert.ok(shots.some((s) => s.form_factor === "wide"));
    for (const s of shots) assert.ok(exists(s.src), `${s.src} is in public/`);
  });
});
