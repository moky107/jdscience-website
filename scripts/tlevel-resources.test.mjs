import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { canonicalizeResource, resourceOpenHref, isHostedOfficialExamCopy, isApprovedPearsonSpecimen } from "../src/resourceNormalize.js";
import { NCFE_TLEVEL_RESOURCES } from "../src/ncfeTLevelResources.js";

assert.ok(NCFE_TLEVEL_RESOURCES.length > 0, "expected T-Level catalogue entries");

for (const item of NCFE_TLEVEL_RESOURCES) {
  assert.equal(item.level, "T-Level");
  assert.match(item.subject, /^(Science|Laboratory Sciences|Food Sciences|Healthcare Science)$/);
  assert.match(item.exam_board, /^(NCFE|Pearson)$/);
  assert.match(
    item.resource_category,
    /^(Specifications|Revision Notes|Past Questions|Mark Schemes|Examiner Reports|Worksheets)$/,
  );
  assert.ok(item.title, "missing title");
  assert.doesNotMatch(item.title, /^\d/, `title must not start with a number: ${item.title}`);
  assert.doesNotMatch(item.title, /^\d+\.\s/, `title must not be numbered: ${item.title}`);
  assert.ok(item.file_name, `missing file_name for ${item.title}`);
  assert.ok(item.series_label, `missing series folder for ${item.title}`);
  assert.match(
    item.file_url_override,
    /^(https:\/\/www\.ncfe\.org\.uk\/media\/|https:\/\/qualifications\.pearson\.com\/content\/dam\/pdf\/|\/resources\/pearson\/tlevel\/)/,
    item.title,
  );
}

const keys = NCFE_TLEVEL_RESOURCES.map(
  (item) => `${item.exam_board}|${item.subject}|${item.resource_category}|${item.series_label}|${item.title}`,
);
assert.equal(keys.length, new Set(keys).size, "duplicate T-Level catalogue titles");

const urls = NCFE_TLEVEL_RESOURCES.map((item) => item.file_url_override);
assert.equal(urls.length, new Set(urls).size, "duplicate T-Level catalogue URLs");

const files = NCFE_TLEVEL_RESOURCES.map((item) => item.file_name);
assert.equal(files.length, new Set(files).size, "duplicate T-Level catalogue file names");

function find(subject, category, series, title) {
  return NCFE_TLEVEL_RESOURCES.find(
    (item) =>
      item.subject === subject &&
      item.resource_category === category &&
      item.series_label === series &&
      item.title === title,
  );
}

assert.ok(find("Science", "Specifications", "Specification", "T Level Science specification (first teaching September 2026)"));
assert.equal(
  find("Science", "Specifications", "Specification", "T Level Science specification (first teaching September 2026)").exam_board,
  "Pearson",
);
assert.ok(find("Science", "Specifications", "Teaching plans 2026–2027", "Biology teaching plan 2026–2027"));
assert.ok(find("Science", "Specifications", "Teaching plans 2026–2027", "Chemistry teaching plan 2026–2027"));
assert.ok(find("Science", "Specifications", "Teaching plans 2026–2027", "Physics teaching plan 2026–2027"));
assert.ok(find("Laboratory Sciences", "Specifications", "Teaching plans 2026–2027", "Laboratory Sciences teaching plan 2026–2027"));
assert.ok(find("Science", "Examiner Reports", "Summer 2025", "Chief examiner report — Core Paper A and B"));
assert.ok(find("Science", "Past Questions", "Summer 2023", "Core Paper A"));
assert.ok(find("Science", "Mark Schemes", "Summer 2023", "Core Paper A mark scheme"));
assert.ok(find("Science", "Past Questions", "Autumn 2023", "Core Paper B"));
assert.ok(find("Science", "Mark Schemes", "Autumn 2023", "Core Paper B mark scheme"));
assert.ok(find("Science", "Past Questions", "Specimen assessment", "Core Paper A"));

assert.ok(find("Laboratory Sciences", "Past Questions", "Summer 2023", "Employer-set project brief"));
assert.ok(find("Laboratory Sciences", "Revision Notes", "Summer 2023", "Employer-set project provider guide"));
assert.ok(find("Laboratory Sciences", "Examiner Reports", "Summer 2023", "Chief examiner report — employer-set project"));
assert.ok(find("Laboratory Sciences", "Revision Notes", "Summer 2023", "Guidance on capturing browsing history"));
assert.ok(find("Laboratory Sciences", "Revision Notes", "Summer 2023", "Statistical techniques"));
assert.ok(find("Laboratory Sciences", "Worksheets", "Summer 2023", "Employer-set project pro-formas"));

assert.ok(find("Healthcare Science", "Past Questions", "Autumn 2023", "Core Paper A"));
assert.ok(find("Healthcare Science", "Past Questions", "Autumn 2023", "Core Paper B"));
assert.ok(find("Healthcare Science", "Mark Schemes", "Autumn 2023", "Core Paper B mark scheme"));
assert.ok(find("Healthcare Science", "Mark Schemes", "Summer 2023", "Core Paper A mark scheme"));
assert.ok(find("Healthcare Science", "Past Questions", "Summer 2023", "Core Paper B"));
assert.ok(find("Healthcare Science", "Mark Schemes", "Employer-set project", "Employer-set project mark scheme"));
assert.ok(find("Healthcare Science", "Examiner Reports", "Autumn 2023", "Chief examiner report — Core Paper A and B"));

assert.equal(
  NCFE_TLEVEL_RESOURCES.filter((item) => /assessment in t levels|southwark college/i.test(item.title)).length,
  0,
  "staff CPD must not be listed",
);

const scienceSummer2025Papers = NCFE_TLEVEL_RESOURCES.filter(
  (item) =>
    item.subject === "Science" &&
    item.series_label === "Summer 2025" &&
    (item.resource_category === "Past Questions" || item.resource_category === "Mark Schemes"),
);
assert.equal(scienceSummer2025Papers.length, 0, "portal-locked Summer 2025 papers must stay omitted");

const authorisedSpecimens = [
  ["paper-1-core-chemistry-question-paper.pdf", "Past Questions", "Paper 1: Core Chemistry", "5d39b98f513d61045b5f5dcd6ee7225ed744c64b"],
  ["paper-1-core-chemistry-mark-scheme.pdf", "Mark Schemes", "Paper 1: Core Chemistry mark scheme", "9ede5f5eaf2ec36d357f4016472388fc9d9dd74c"],
  ["paper-2-core-biology-question-paper.pdf", "Past Questions", "Paper 2: Core Biology", "258bc561942c18cb20acd44f1a474cf5a9fcdd96"],
  ["paper-2-core-biology-mark-scheme.pdf", "Mark Schemes", "Paper 2: Core Biology mark scheme", "30d788dc6e3b0ac0aa1aa5218542a9b15362ab6d"],
  ["paper-3-core-physics-question-paper.pdf", "Past Questions", "Paper 3: Core Physics", "3842f078cc23e89d6f6f5171b8b2204519015251"],
  ["paper-3-core-physics-mark-scheme.pdf", "Mark Schemes", "Paper 3: Core Physics mark scheme", "ed860b28fe729849ac92953915e24e09005a69d6"],
];
for (const [filename, category, title, expectedGitHash] of authorisedSpecimens) {
  const item = find("Science", category, "2026 specimen assessments", title);
  assert.ok(item, title);
  assert.equal(item.exam_board, "Pearson");
  assert.ok(isApprovedPearsonSpecimen(item));
  const url = "/resources/pearson/tlevel/science/specimen-2026/" + filename;
  assert.equal(item.file_url_override, url);
  const staticItem = { ...item, id: "static-test", file_url: url, published: true };
  const canonical = canonicalizeResource(staticItem);
  assert.ok(canonical, title);
  assert.equal(resourceOpenHref(canonical), url);
  assert.ok(isHostedOfficialExamCopy({ ...staticItem, id: 123 }), "unapproved dynamic copies remain hidden");
  assert.ok(isHostedOfficialExamCopy({ ...staticItem, file_url: "/resources/pearson/other-paper.pdf", file_url_override: undefined }), "other hosted papers remain hidden");
  const data = fs.readFileSync(new URL(".."+"/public"+url, import.meta.url));
  assert.equal(data.subarray(0, 5).toString(), "%PDF-");
  assert.equal(createHash("sha1").update("blob " + data.length).update(Buffer.from([0])).update(data).digest("hex"), expectedGitHash);
}
assert.equal(NCFE_TLEVEL_RESOURCES.filter(isApprovedPearsonSpecimen).length, 6);
console.log(`t-level resources catalogue tests passed (${NCFE_TLEVEL_RESOURCES.length} items)`);
